import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import LoginScreen from '@/app/login'
import { AuthProvider } from '@/context/AuthProvider'

const fetchMock = jest.fn()
const mockReplace = jest.fn()

jest.mock('expo-router', () => ({
  router: { replace: (...args: unknown[]) => mockReplace(...args) },
}))

describe('LoginScreen', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    fetchMock.mockReset()
    mockReplace.mockReset()
    globalThis.fetch = fetchMock
  })

  const renderScreen = async () => render(
    <AuthProvider>
      <LoginScreen />
    </AuthProvider>,
  )

  it('shows the ENNOVA sign-in form without unrelated navigation', async () => {
    const view = await renderScreen()

    expect(view.queryByText('ENNOVA')).toBeNull()
    expect(view.queryByText('YOUR MEMORIES. YOUR LEGACY.')).toBeNull()
    expect(view.getByText('Welcome Back')).toBeTruthy()
    expect(view.getByLabelText('Username')).toBeTruthy()
    expect(view.getByLabelText('Password')).toBeTruthy()
    expect(view.getByRole('button', { name: 'Create account' })).toBeTruthy()
    expect(view.queryByText('Register with an invitation code')).toBeNull()
  })

  it('validates required fields without making a request', async () => {
    const view = await renderScreen()

    await fireEvent.press(view.getByRole('button', { name: 'Sign in' }))

    expect(view.getByText('Enter your username and password to continue.')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows live registration username requirements, normalized length, and validity', async () => {
    const view = await renderScreen()
    await fireEvent.press(view.getByRole('button', { name: 'Create account' }))

    const username = view.getByLabelText('Username')
    expect(username.props.maxLength).toBe(64)
    expect(username.props.autoCapitalize).toBe('none')
    expect(username.props.autoCorrect).toBe(false)
    expect(view.getByText(/Use 3–64 characters/)).toBeTruthy()
    await fireEvent.changeText(username, 'ab@')
    expect(view.getByText('Please use only letters, numbers, dots, underscores, or hyphens.')).toBeTruthy()
    await fireEvent.changeText(username, '  Ａ..  ')
    expect(view.getByText('Username format looks good.')).toBeTruthy()
  })

  it('blocks invalid registration usernames before making an API request', async () => {
    const view = await renderScreen()
    await fireEvent.press(view.getByRole('button', { name: 'Create account' }))
    await fireEvent.changeText(view.getByLabelText('Email address'), 'owner@example.test')
    await fireEvent.changeText(view.getByLabelText('Username'), 'ab')
    await fireEvent.changeText(view.getByLabelText('Password'), 'sample-password')
    await fireEvent.press(view.getByRole('button', { name: 'Create account now' }))

    expect(view.getByText('Your username must be at least 3 characters.')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('debounces availability checks, skips short names, and shows available or taken feedback', async () => {
    jest.useFakeTimers()
    try {
      fetchMock.mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify({ available: true }) })
        .mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify({ available: false }) })
      const view = await renderScreen()
      await fireEvent.press(view.getByRole('button', { name: 'Create account' }))
      await fireEvent.changeText(view.getByLabelText('Username'), 'ab')
      await act(async () => jest.advanceTimersByTimeAsync(700))
      expect(fetchMock).not.toHaveBeenCalled()
      await fireEvent.changeText(view.getByLabelText('Username'), 'new_name')
      await act(async () => jest.advanceTimersByTimeAsync(599))
      expect(fetchMock).not.toHaveBeenCalled()
      await act(async () => jest.advanceTimersByTimeAsync(1))
      expect(await view.findByText('Username is available!')).toBeTruthy()
      expect(fetchMock).toHaveBeenCalledWith('http://localhost:5000/auth/username-availability?username=new_name', expect.anything())
      await fireEvent.changeText(view.getByLabelText('Username'), 'taken_name')
      expect(view.queryByText('Username is available!')).toBeNull()
      await act(async () => jest.advanceTimersByTimeAsync(600))
      expect(await view.findByText('Username already exists. Try another one.')).toBeTruthy()
    } finally {
      jest.useRealTimers()
    }
  })

  it('shows a neutral availability message after a network error', async () => {
    jest.useFakeTimers()
    try {
      fetchMock.mockRejectedValueOnce(new Error('offline'))
      const view = await renderScreen()
      await fireEvent.press(view.getByRole('button', { name: 'Create account' }))
      await fireEvent.changeText(view.getByLabelText('Username'), 'network_name')
      await act(async () => jest.advanceTimersByTimeAsync(600))
      expect(await view.findByText("Couldn't check username right now. Please try again.")).toBeTruthy()
    } finally {
      jest.useRealTimers()
    }
  })

  it('toggles password visibility', async () => {
    const view = await renderScreen()
    const password = view.getByLabelText('Password')

    expect(password.props.secureTextEntry).toBe(true)
    await fireEvent.press(view.getByRole('button', { name: 'Show password' }))
    expect(view.getByLabelText('Password').props.secureTextEntry).toBe(false)
    expect(view.getByRole('button', { name: 'Hide password' })).toBeTruthy()
  })

  it('keeps registration password visibility independent and validates requirements and matching live', async () => {
    const view = await renderScreen()
    await fireEvent.press(view.getByRole('button', { name: 'Create account' }))
    const password = view.getByLabelText('Password')
    const confirmation = view.getByLabelText('Confirm Password')
    expect(password.props.secureTextEntry).toBe(true)
    expect(confirmation.props.secureTextEntry).toBe(true)
    expect(view.getByText('Your password must be between 10 and 128 characters long.')).toBeTruthy()

    await fireEvent.press(view.getByRole('button', { name: 'Show confirm password' }))
    expect(view.getByLabelText('Password').props.secureTextEntry).toBe(true)
    expect(view.getByLabelText('Confirm Password').props.secureTextEntry).toBe(false)
    await fireEvent.press(view.getByRole('button', { name: 'Show password' }))
    expect(view.getByLabelText('Password').props.secureTextEntry).toBe(false)
    expect(view.getByLabelText('Confirm Password').props.secureTextEntry).toBe(false)

    await fireEvent.changeText(password, 'short')
    expect(view.getByText('Password must be 10–128 characters long.')).toBeTruthy()
    await fireEvent.changeText(password, 'valid-password')
    expect(view.getByText('Password meets the requirements.')).toBeTruthy()
    await fireEvent.changeText(confirmation, 'different-password')
    expect(view.getByText('Your passwords do not match.')).toBeTruthy()
    await fireEvent.changeText(confirmation, 'valid-password')
    expect(view.queryByText('Your passwords do not match.')).toBeNull()
  })

  it('uses the existing backend login and navigates to the tabs after success', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ access_token: 'test-token', token_type: 'Bearer' }),
    })
    const view = await renderScreen()
    await fireEvent.changeText(view.getByLabelText('Username'), ' sample_owner ')
    await fireEvent.changeText(view.getByLabelText('Password'), 'sample-password')
    await fireEvent.press(view.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(tabs)'))
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:5000/auth/login',
      expect.objectContaining({
        body: JSON.stringify({ username: 'sample_owner', password: 'sample-password' }),
      }),
    )
  })

  it('displays authentication errors from the existing API', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ code: 'invalid_credentials' }),
    })
    const view = await renderScreen()
    await fireEvent.changeText(view.getByLabelText('Username'), 'sample_owner')
    await fireEvent.changeText(view.getByLabelText('Password'), 'wrong-password')
    await fireEvent.press(view.getByRole('button', { name: 'Sign in' }))

    expect(await view.findByText('The username or password is incorrect.')).toBeTruthy()
  })

  it('shows a login rate-limit countdown and disables sign in', async () => {
    jest.useFakeTimers()
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: { get: (name: string) => name === 'Retry-After' ? '2' : null },
      text: async () => JSON.stringify({ code: 'rate_limited' }),
    })
    try {
      const view = await renderScreen()
      await fireEvent.changeText(view.getByLabelText('Username'), 'sample_owner')
      await fireEvent.changeText(view.getByLabelText('Password'), 'sample-password')
      await fireEvent.press(view.getByRole('button', { name: 'Sign in' }))
      expect(await view.findByText('Too Many Attempts')).toBeTruthy()
      expect(view.getByText(/Please try again in 2 seconds\./)).toBeTruthy()
      expect(view.getByRole('button', { name: 'Sign in' }).props.accessibilityState.disabled).toBe(true)
      await act(async () => jest.advanceTimersByTimeAsync(2100))
      expect(view.getByRole('button', { name: 'Sign in' }).props.accessibilityState.disabled).toBe(false)
    } finally {
      jest.useRealTimers()
    }
  })

  it('shows registration rate limiting without inventing a wait when no retry metadata exists', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: async () => JSON.stringify({ code: 'rate_limited' }),
    })
    const view = await renderScreen()
    await fireEvent.press(view.getByRole('button', { name: 'Create account' }))
    await fireEvent.changeText(view.getByLabelText('Email address'), 'owner@example.test')
    await fireEvent.changeText(view.getByLabelText('Username'), 'new_owner')
    await fireEvent.changeText(view.getByLabelText('Password'), 'sample-password')
    await fireEvent.changeText(view.getByLabelText('Confirm Password'), 'sample-password')
    await fireEvent.press(view.getByRole('button', { name: 'Create account now' }))
    expect(await view.findByText('Too Many Requests')).toBeTruthy()
    expect(view.getByText(/Registration requests are temporarily limited\. Please wait before trying again\./)).toBeTruthy()
    expect(view.getByRole('button', { name: 'Create account now' }).props.accessibilityState.disabled).toBe(false)
  })

  it('creates an owner account through the existing registration flow', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () => JSON.stringify({
          account_id: 'owner-id',
          username: 'new_owner',
          owner_id: 'owner-id',
          person_id: 'new_owner',
          role: 'owner',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ access_token: 'test-token', token_type: 'Bearer' }),
      })
    const view = await renderScreen()
    await fireEvent.press(view.getByRole('button', { name: 'Create account' }))
    await fireEvent.changeText(view.getByLabelText('Email address'), ' owner@example.com ')
    await fireEvent.changeText(view.getByLabelText('Username'), 'New_Owner')
    await fireEvent.changeText(view.getByLabelText('Password'), 'sample-password')
    await fireEvent.changeText(view.getByLabelText('Confirm Password'), 'sample-password')
    await fireEvent.press(view.getByRole('button', { name: 'Create account now' }))

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(tabs)'))
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://localhost:5000/auth/register-owner',
      expect.objectContaining({
        body: JSON.stringify({
          username: 'New_Owner',
          email: 'owner@example.com',
          password: 'sample-password',
        }),
      }),
    )
  })

  it('shows username conflicts inline and clears the message when edited', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      text: async () => JSON.stringify({ code: 'conflict', message: 'That username is already in use.' }),
    }).mockResolvedValueOnce({
      ok: true,
      status: 201,
      text: async () => JSON.stringify({ account_id: 'owner-id', username: 'new_owner', owner_id: 'owner-id', person_id: 'new_owner', role: 'owner' }),
    }).mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ access_token: 'test-token', token_type: 'Bearer' }),
    })
    const view = await renderScreen()
    await fireEvent.press(view.getByRole('button', { name: 'Create account' }))
    expect(view.getAllByLabelText(/Username|Email address|Password|Confirm Password/).map((field) => field.props.accessibilityLabel)).toEqual(['Username', 'Email address', 'Password', 'Confirm Password'])
    await fireEvent.changeText(view.getByLabelText('Username'), 'taken_name')
    await fireEvent.changeText(view.getByLabelText('Email address'), 'owner@example.test')
    await fireEvent.changeText(view.getByLabelText('Password'), 'sample-password')
    await fireEvent.changeText(view.getByLabelText('Confirm Password'), 'sample-password')
    await fireEvent.press(view.getByRole('button', { name: 'Create account now' }))
    expect(await view.findByText('Username already exists. Try another one.')).toBeTruthy()
    await fireEvent.changeText(view.getByLabelText('Username'), 'new_owner')
    expect(view.queryByText('Username already exists. Try another one.')).toBeNull()
    await fireEvent.press(view.getByRole('button', { name: 'Create account now' }))
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(tabs)'))
  })
})
