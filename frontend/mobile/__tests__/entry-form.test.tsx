// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: n/a (interface tests)

import { useEffect, useState } from 'react'
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import { Keyboard, Platform, Pressable, Text } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import NewEntryScreen from '@/app/entries/new'
import { AppDataProvider } from '@/context/AppDataProvider'
import { AuthProvider, useAuth } from '@/context/AuthProvider'
import { PolicyPublishManager } from '@/components/PolicyPublishManager'

let mockEntryKindParam: string | undefined
const mockUsePreventRemove = jest.fn()
const mockRepeatNavigation = jest.fn()
const ownerToken = `header.${btoa(JSON.stringify({ role: 'owner', sub: 'account-owner', owner_id: 'account-owner' }))}.signature`

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ kind: mockEntryKindParam }),
  usePreventRemove: (...args: Parameters<typeof mockUsePreventRemove>) => mockUsePreventRemove(...args),
  router: {
    back: jest.fn(() => {
      const latestCall = mockUsePreventRemove.mock.calls[mockUsePreventRemove.mock.calls.length - 1]
      if (latestCall?.[0] && latestCall[1]) {
        latestCall[1]({ repeat: mockRepeatNavigation })
      }
    }),
    replace: jest.fn(),
  },
}))

let authContext: ReturnType<typeof useAuth> | null = null

function AuthCapture() {
  const context = useAuth()
  useEffect(() => {
    authContext = context
  }, [context])
  return null
}

function TestApp() {
  const [showEntry, setShowEntry] = useState(true)
  useEffect(() => {
    mockRepeatNavigation.mockImplementation(() => setShowEntry(false))
  }, [])
  return (
    <>
      {showEntry ? <NewEntryScreen /> : <Text>Another screen</Text>}
      <Pressable
        accessibilityRole="button"
        onPress={() => setShowEntry(false)}
      >
        <Text>Navigate away</Text>
      </Pressable>
    </>
  )
}

type MockRequest = {
  path: string
  method: string
  body?: unknown
}

function mockBackend({
  entryStatus = 201,
  entryCode = 'conflict',
  policyStatus = 201,
  policyCode = '',
  beneficiaryStatus = 200,
  beneficiaryDelayMs = 0,
  beneficiaries = [
    { account_id: 'account-beneficiary', recipient_id: 'sample_person', username: 'sister_ennova', relationship: 'sister' },
  ],
}: {
  entryStatus?: number
  entryCode?: string
  policyStatus?: number
  policyCode?: string
  beneficiaryStatus?: number
  beneficiaryDelayMs?: number
  beneficiaries?: { account_id: string; recipient_id: string; username: string; relationship: string | null }[]
} = {}) {
  const requests: MockRequest[] = []
  globalThis.fetch = jest.fn().mockImplementation(async (url: string, options?: RequestInit) => {
    const path = new URL(url).pathname
    const method = options?.method ?? 'GET'
    const body = typeof options?.body === 'string' ? JSON.parse(options.body) : undefined
    requests.push({ path, method, body })

    let status = 200
    let payload: unknown = {}
    if (path === '/auth/login') {
      payload = { access_token: ownerToken, token_type: 'Bearer' }
    } else if (path === '/auth/beneficiaries') {
      status = beneficiaryStatus
      payload = status >= 200 && status < 300 ? { results: beneficiaries } : { code: 'request_failed' }
    } else if (path === '/entries' && method === 'GET') {
      payload = { entries: [] }
    } else if (path === '/entries' && method === 'POST') {
      status = entryStatus
      payload = status === 201
        ? {
            entry_id: 'fictional-wishes',
            kind: 'letter',
            created_at: '2040-01-01T00:00:00Z',
            topics: [],
            disclaimer: 'Fictional server disclaimer.',
            writing_mode: body?.writing_mode ?? 'verbatim',
            processed_content: body?.processed_content ?? body?.content ?? '',
            changes: [],
            suggestions: body?.writing_mode === 'review' ? ['Entry is missing terminal punctuation.'] : [],
            review_id: body?.writing_mode === 'review' ? 'review-1' : undefined,
            pending: body?.writing_mode === 'review',
            derived_version_id: body?.writing_mode === 'light_fix' ? 'version-1' : undefined,
            mentioned_account_ids: body?.mentioned_account_ids ?? [],
          }
        : { code: entryCode }
    } else if (path === '/writing-mode-preview' && method === 'POST') {
      payload = { writing_mode: 'light_fix', processed_content: 'The corrected diary text.' }
    } else if (/^\/entries\/[^/]+\/writing-mode$/.test(path) && method === 'POST') {
      payload = {
        writing_mode: body?.writing_mode,
        processed_content: 'Recovered corrected text.',
        derived_version_id: body?.writing_mode === 'light_fix' ? 'version-retry' : undefined,
        review_id: body?.writing_mode === 'review' ? 'review-retry' : undefined,
        pending: body?.writing_mode === 'review',
        suggestions: [],
      }
    } else if (path.startsWith('/entries/') && method === 'GET') {
      payload = { entry_id: path.split('/')[2], content: 'Original that was saved', kind: 'diary', topics: [], names: [], created_at: '2040-01-01T00:00:00Z' }
    } else if (path === '/writing-reviews/review-1/accept' && method === 'POST') {
      payload = { review_id: 'review-1', status: 'accepted', derived_version_id: 'version-1', content: 'Fictional corrected content.' }
    } else if (path === '/writing-reviews/review-1/reject' && method === 'POST') {
      payload = { review_id: 'review-1', status: 'rejected' }
    } else if (path === '/policy' && method === 'PUT') {
      status = policyStatus
      payload = status === 201
        ? { version: 1, status: 'active' }
        : { code: policyCode || 'policy_syntax_error', line: 1, column: 1 }
    }

    if (path === '/auth/beneficiaries' && beneficiaryDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, beneficiaryDelayMs))
    }
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => JSON.stringify(payload),
    } as Response
  })
  return requests
}

async function authenticate() {
  await act(async () => {
    if (!authContext) throw new Error('Auth context was not captured')
    await authContext.login('fictional-owner', 'fictional-password')
  })
}

function localDate(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

async function confirmLetterSave(view: Awaited<ReturnType<typeof render>>, recipientUsername = 'sister_ennova') {
  const releaseDate = localDate(new Date())
  await fireEvent.press(view.getByRole('button', { name: 'Save Letter' }))
  await waitFor(() => expect(view.getByRole('button', { name: `Select recipient ${recipientUsername}` })).toBeTruthy())
  await fireEvent.press(view.getByRole('button', { name: `Select recipient ${recipientUsername}` }))
  await fireEvent.press(view.getByRole('button', { name: `Release date ${releaseDate}` }))
  await fireEvent.press(view.getByRole('button', { name: 'Confirm and save letter' }))
  return releaseDate
}

async function renderEntryScreen(bottomInset = 0) {
  return await render(
    <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom: bottomInset, left: 0 }}>
      <AuthProvider>
        <AppDataProvider>
          <AuthCapture />
          <TestApp />
          <PolicyPublishManager />
        </AppDataProvider>
      </AuthProvider>
    </SafeAreaInsetsContext.Provider>,
  )
}

function latestPreventRemoveCall() {
  return mockUsePreventRemove.mock.calls[mockUsePreventRemove.mock.calls.length - 1]
}

describe('NewEntryScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockUsePreventRemove.mockReset().mockReturnValue(jest.fn())
    mockRepeatNavigation.mockReset()
    authContext = null
    mockEntryKindParam = undefined
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('saves a diary entry without a visibility choice or payload field', async () => {
    const requests = mockBackend()
    const view = await renderEntryScreen()
    await authenticate()

    expect(view.queryByText('Visibility label')).toBeNull()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional diary')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Fictional diary content')
    await fireEvent.press(view.getByRole('button', { name: 'Save entry' }))

    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith('/(tabs)/journal')
    })
    expect(latestPreventRemoveCall()?.[0]).toBe(false)
    expect(view.queryByTestId('discard-changes-modal')).toBeNull()
    expect(requests.find((request) => request.path === '/entries' && request.method === 'POST')?.body).toEqual({
      entry_id: 'fictional-diary',
      title: 'Fictional diary',
      kind: 'diary',
      content: 'Fictional diary content',
      writing_mode: 'verbatim',
      mentioned_account_ids: [],
    })
  })

  it('renders an unboxed multiline diary canvas with a date and writing-mode control', async () => {
    const view = await renderEntryScreen()
    expect(within(view.getByTestId('diary-writing-scroll')).queryByLabelText('Entry title')).toBeNull()
    expect(view.getByLabelText('Entry content').props.multiline).toBe(true)
    expect(view.getByText(new Intl.DateTimeFormat('en', { dateStyle: 'full' }).format(new Date()))).toBeTruthy()
    expect(view.queryByRole('button', { name: 'Open people mentions' })).toBeNull()
    const writingModeButton = view.getByRole('button', { name: 'Writing mode: Verbatim' })
    expect(writingModeButton).toBeTruthy()
  })

  it('uses the diary composer layout for letters and collects delivery details in the Save modal', async () => {
    mockEntryKindParam = 'letter'
    const view = await renderEntryScreen()

    expect(view.getByTestId('letter-writing-scroll')).toBeTruthy()
    expect(view.queryByText('LETTER OF WISHES')).toBeNull()
    expect(view.getByLabelText('Writing mode: Verbatim')).toBeTruthy()
    expect(view.queryByRole('button', { name: 'Open people mentions' })).toBeNull()
    expect(view.getByTestId('entry-actions')).toBeTruthy()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'A letter')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Letter contents')
    await fireEvent.press(view.getByRole('button', { name: 'Save Letter' }))
    expect(view.getByTestId('letter-save-modal')).toBeTruthy()
    expect(view.queryByText(/date alone never grants access/i)).toBeNull()
    expect(view.getByText('PRIVATE UNTIL AUTHORIZED')).toBeTruthy()
  })

  it('adds the bottom safe-area inset to diary and letter action areas', async () => {
    const keyboardCallbacks = new Map<string, (() => void)[]>()
    const keyboardEvent = {
      endCoordinates: { screenX: 0, screenY: 600, width: 360, height: 300 },
      duration: 250,
      easing: 'keyboard',
      target: 0,
    }
    jest.spyOn(Keyboard, 'addListener').mockImplementation((event, listener) => {
      const callbacks = keyboardCallbacks.get(event) ?? []
      callbacks.push(() => listener(keyboardEvent as never))
      keyboardCallbacks.set(event, callbacks)
      return { remove: jest.fn() } as ReturnType<typeof Keyboard.addListener>
    })
    const diaryView = await renderEntryScreen(36)
    expect(diaryView.getByTestId('diary-toolbar').props.style)
      .toEqual(expect.arrayContaining([expect.objectContaining({ paddingBottom: 36 })]))
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    expect(keyboardCallbacks.has(showEvent)).toBe(true)
    await act(async () => keyboardCallbacks.get(showEvent)?.forEach((callback) => callback()))
    expect(diaryView.getByTestId('diary-toolbar').props.style)
      .toEqual(expect.arrayContaining([expect.objectContaining({ paddingBottom: 0 })]))
    await act(async () => keyboardCallbacks.get(hideEvent)?.forEach((callback) => callback()))
    expect(diaryView.getByTestId('diary-toolbar').props.style)
      .toEqual(expect.arrayContaining([expect.objectContaining({ paddingBottom: 36 })]))
    await diaryView.unmount()

    keyboardCallbacks.clear()
    mockEntryKindParam = 'letter'
    const letterView = await renderEntryScreen(36)
    expect(letterView.getByTestId('entry-actions').props.style)
      .toEqual(expect.arrayContaining([expect.objectContaining({ paddingBottom: 36 })]))
    await act(async () => keyboardCallbacks.get(showEvent)?.forEach((callback) => callback()))
    expect(letterView.getByTestId('entry-actions').props.style)
      .toEqual(expect.arrayContaining([expect.objectContaining({ paddingBottom: 0, marginBottom: 0 })]))
    await act(async () => keyboardCallbacks.get(hideEvent)?.forEach((callback) => callback()))
    expect(letterView.getByTestId('entry-actions').props.style)
      .toEqual(expect.arrayContaining([expect.objectContaining({ paddingBottom: 36, marginBottom: 0 })]))
  })

  it('guards dirty navigation and preserves values on Stay, then repeats the action on Discard', async () => {
    const requests = mockBackend()
    const view = await renderEntryScreen()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional draft')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Draft body #family')

    expect(latestPreventRemoveCall()?.[0]).toBe(true)
    await fireEvent.press(view.getByRole('button', { name: 'Cancel entry' }))

    expect(view.getByTestId('discard-changes-modal')).toBeTruthy()
    expect(view.getByText('You have unsaved changes. Are you sure you want to leave? Your content will be lost.')).toBeTruthy()
    await fireEvent.press(view.getByRole('button', { name: 'Cancel entry' }))
    expect(view.getAllByTestId('discard-changes-modal')).toHaveLength(1)
    expect(router.back).toHaveBeenCalledTimes(1)
    await fireEvent.press(view.getByRole('button', { name: 'Stay' }))
    expect(view.getByLabelText('Entry title').props.value).toBe('Fictional draft')
    expect(view.getByLabelText('Entry content').props.value).toBe('Draft body #family')

    await fireEvent.press(view.getByRole('button', { name: 'Cancel entry' }))
    await fireEvent.press(view.getByRole('button', { name: 'Discard' }))
    expect(mockRepeatNavigation).toHaveBeenCalledTimes(1)
    expect(requests.some((request) => request.path === '/entries' && request.method === 'POST')).toBe(false)
    await waitFor(() => expect(view.getByText('Another screen')).toBeTruthy())
  })

  it('does not show a discard modal when cancelling an untouched form', async () => {
    const view = await renderEntryScreen()

    await fireEvent.press(view.getByRole('button', { name: 'Cancel entry' }))
    await fireEvent.press(view.getByRole('button', { name: 'Cancel entry' }))

    expect(router.back).toHaveBeenCalledTimes(1)
    expect(view.queryByTestId('discard-changes-modal')).toBeNull()
    expect(latestPreventRemoveCall()?.[0]).toBe(false)
  })

  it('keeps an unconfirmed letter draft local when the owner cancels the Save modal', async () => {
    const requests = mockBackend()
    mockEntryKindParam = 'letter'
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Unconfirmed draft')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Private draft text')
    await fireEvent.press(view.getByRole('button', { name: 'Save Letter' }))
    expect(view.getByTestId('letter-save-modal')).toBeTruthy()
    await fireEvent.press(view.getByRole('button', { name: 'Cancel letter save' }))
    expect(view.queryByTestId('letter-save-modal')).toBeNull()
    expect(requests.some((request) => request.path === '/entries' && request.method === 'POST')).toBe(false)
    expect(view.getByLabelText('Entry content').props.value).toBe('Private draft text')
  })

  it('removes mention search controls and does not request or submit mention data', async () => {
    const requests = mockBackend()
    const view = await renderEntryScreen()
    await authenticate()
    expect(view.queryByRole('button', { name: 'Open people mentions' })).toBeNull()
    expect(view.queryByLabelText('Search ENNOVA usernames')).toBeNull()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'No mentions')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Content stays private.')
    await fireEvent.press(view.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(tabs)/journal'))
    expect(requests.some((request) => request.path === '/accounts/search')).toBe(false)
    expect(requests.find((request) => request.path === '/entries' && request.method === 'POST')?.body).toHaveProperty('mentioned_account_ids', [])
  })

  it('keeps unsaved changes guarded when the save request fails', async () => {
    mockBackend({ entryStatus: 409 })
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional draft')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Draft body')
    await fireEvent.press(view.getByRole('button', { name: 'Save entry' }))

    await waitFor(() => expect(view.getByText('The requested resource already exists.')).toBeTruthy())
    expect(latestPreventRemoveCall()?.[0]).toBe(true)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('previews Light Fix before saving and saves the confirmed suggestion with the original', async () => {
    const requests = mockBackend()
    const view = await renderEntryScreen()
    await authenticate()
    const original = '  teh original diary text  '
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional light fix')
    await fireEvent.changeText(view.getByLabelText('Entry content'), original)
    await fireEvent.press(view.getByRole('button', { name: 'Writing mode: Verbatim' }))
    await fireEvent.press(view.getByRole('button', { name: 'Light fix' }))
    await fireEvent.press(view.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(view.getByTestId('light-fix-review-modal')).toBeTruthy())
    expect(requests.some((request) => request.path === '/writing-mode-preview' && request.method === 'POST' && (request.body as { content?: string } | undefined)?.content === original)).toBe(true)
    expect(requests.some((request) => request.path === '/entries' && request.method === 'POST')).toBe(false)
    await fireEvent.press(view.getByRole('button', { name: 'Continue & Save' }))
    await waitFor(() => expect(view.getByText('Light Fix result')).toBeTruthy())
    expect(requests.find((request) => request.path === '/entries' && request.method === 'POST')?.body)
      .toMatchObject({ content: original, processed_content: 'The corrected diary text.', writing_mode: 'light_fix' })
    await fireEvent.press(view.getByRole('button', { name: 'Continue with light fix' }))
    expect(router.replace).toHaveBeenCalledWith('/(tabs)/journal')
  })

  it('lets the owner return to editing without saving a Light Fix suggestion', async () => {
    const requests = mockBackend()
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional draft')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Original draft text.')
    await fireEvent.press(view.getByRole('button', { name: 'Writing mode: Verbatim' }))
    await fireEvent.press(view.getByRole('button', { name: 'Light fix' }))
    await fireEvent.press(view.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(view.getByTestId('light-fix-review-modal')).toBeTruthy())
    await fireEvent.press(view.getByRole('button', { name: 'Back to Edit' }))
    expect(view.getByLabelText('Entry content').props.value).toBe('Original draft text.')
    expect(requests.some((request) => request.path === '/entries' && request.method === 'POST')).toBe(false)
  })

  it('submits the selected Review mode, preserves the original, and waits for confirmation', async () => {
    const requests = mockBackend()
    const view = await renderEntryScreen()
    await authenticate()
    const original = '  I wrote this exactly  '
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional review')
    await fireEvent.changeText(view.getByLabelText('Entry content'), original)
    await fireEvent.press(view.getByRole('button', { name: 'Writing mode: Verbatim' }))
    await fireEvent.press(view.getByRole('button', { name: 'Review' }))
    await fireEvent.press(view.getByRole('button', { name: 'Save entry' }))

    await waitFor(() => expect(view.getByText('Review suggestions')).toBeTruthy())
    const posted = requests.find((request) => request.path === '/entries' && request.method === 'POST')
    expect(posted?.body).toMatchObject({ content: original, writing_mode: 'review' })
    expect(posted?.body).toHaveProperty('mentioned_account_ids', [])
    expect(router.replace).not.toHaveBeenCalled()
    await fireEvent.press(view.getByRole('button', { name: 'Accept review' }))
    await waitFor(() => expect(view.getByText('Review accepted.')).toBeTruthy())
    expect(requests.some((request) => request.path === '/writing-reviews/review-1/accept' && request.method === 'POST')).toBe(true)
    expect(router.replace).not.toHaveBeenCalled()
    expect(requests.filter((request) => request.path === '/entries' && request.method === 'POST')).toHaveLength(1)
  })

  it('uses the same pending Review and explicit resolution UI for a letter', async () => {
    const requests = mockBackend()
    mockEntryKindParam = 'letter'
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Letter review')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Original letter text.')
    await fireEvent.press(view.getByRole('button', { name: 'Writing mode: Verbatim' }))
    await fireEvent.press(view.getByRole('button', { name: 'Review' }))
    const releaseDate = await confirmLetterSave(view)

    await waitFor(() => expect(view.getByText('Pending review. Your original is unchanged.')).toBeTruthy())
    expect(view.getByLabelText('Original entry text').props.children).toBe('Original letter text.')
    expect(requests.find((request) => request.path === '/entries' && request.method === 'POST')?.body)
      .toMatchObject({ kind: 'letter', writing_mode: 'review', content: 'Original letter text.', recipient_id: 'sample_person', scheduled_release_date: releaseDate, confirmed: true })
    await fireEvent.press(view.getByRole('button', { name: 'Reject review' }))
    await waitFor(() => expect(view.getByText('Review rejected.')).toBeTruthy())
    expect(requests.some((request) => request.path === '/writing-reviews/review-1/reject' && request.method === 'POST')).toBe(true)
  })

  it('retries failed Light Fix by saved entry ID without reposting the original', async () => {
    const requests = mockBackend({ entryStatus: 503, entryCode: 'ai_service_unavailable' })
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Original that was saved')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Original that was saved')
    await fireEvent.press(view.getByRole('button', { name: 'Writing mode: Verbatim' }))
    await fireEvent.press(view.getByRole('button', { name: 'Light fix' }))
    await fireEvent.press(view.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(view.getByTestId('light-fix-review-modal')).toBeTruthy())
    await fireEvent.press(view.getByRole('button', { name: 'Continue & Save' }))
    await waitFor(() => expect(view.getByRole('button', { name: 'Retry writing mode' })).toBeTruthy())
    await fireEvent.press(view.getByRole('button', { name: 'Retry writing mode' }))
    await waitFor(() => expect(view.getByText('Recovered corrected text.')).toBeTruthy())
    expect(requests.filter((item) => item.path === '/entries' && item.method === 'POST')).toHaveLength(1)
    expect(requests.some((item) => item.path === '/entries/original-that-was-saved/writing-mode' && item.method === 'POST' && (item.body as { writing_mode?: string })?.writing_mode === 'light_fix')).toBe(true)
  })

  it('retries failed Review processing by saved entry ID and shows the pending proposal', async () => {
    const requests = mockBackend({ entryStatus: 503, entryCode: 'ai_service_unavailable' })
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Original that was saved')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Original that was saved')
    await fireEvent.press(view.getByRole('button', { name: 'Writing mode: Verbatim' }))
    await fireEvent.press(view.getByRole('button', { name: 'Review' }))
    await fireEvent.press(view.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(view.getByRole('button', { name: 'Retry writing mode' })).toBeTruthy())
    await fireEvent.press(view.getByRole('button', { name: 'Retry writing mode' }))
    await waitFor(() => expect(view.getByText('Pending review. Your original is unchanged.')).toBeTruthy())
    expect(requests.filter((item) => item.path === '/entries' && item.method === 'POST')).toHaveLength(1)
    expect(requests.some((item) => item.path === '/entries/original-that-was-saved/writing-mode' && item.method === 'POST' && (item.body as { writing_mode?: string })?.writing_mode === 'review')).toBe(true)
  })

  it('requires an authenticated verified recipient and an explicitly selected date before finalizing', async () => {
    const requests = mockBackend()
    mockEntryKindParam = 'letter'
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional wishes')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Fictional letter body')
    await fireEvent.press(view.getByRole('button', { name: 'Save Letter' }))

    const confirm = view.getByRole('button', { name: 'Confirm and save letter' })
    expect(confirm.props.accessibilityState.disabled).toBe(true)
    await fireEvent.press(view.getByRole('button', { name: 'Select recipient sister_ennova' }))
    expect(view.getByRole('button', { name: 'Confirm and save letter' }).props.accessibilityState.disabled).toBe(true)
    const releaseDate = localDate(new Date())
    await fireEvent.press(view.getByRole('button', { name: `Release date ${releaseDate}` }))
    expect(view.getByRole('button', { name: 'Confirm and save letter' }).props.accessibilityState.disabled).toBe(false)
    expect(requests.some((request) => request.path === '/entries' && request.method === 'POST')).toBe(false)
    await fireEvent.press(view.getByRole('button', { name: 'Confirm and save letter' }))
    await waitFor(() => expect(requests.some((request) => request.path === '/entries' && request.method === 'POST')).toBe(true))
    expect(requests.find((request) => request.path === '/entries' && request.method === 'POST')?.body)
      .toMatchObject({ recipient_id: 'sample_person', scheduled_release_date: releaseDate, confirmed: true })
  })

  it('starts in Letter mode and submits recipient and date from the save confirmation', async () => {
    const requests = mockBackend()
    mockEntryKindParam = 'letter'
    const view = await renderEntryScreen()
    await authenticate()
    expect(view.queryByLabelText('Letter recipient')).toBeNull()
    expect(view.queryByLabelText('Letter release date')).toBeNull()

    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Wishes from chooser')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Fictional letter content')
    const releaseDate = await confirmLetterSave(view)

    const post = requests.find((request) => request.path === '/entries' && request.method === 'POST')
    expect(post?.body).toMatchObject({ kind: 'letter', title: 'Wishes from chooser', recipient_id: 'sample_person', scheduled_release_date: releaseDate, confirmed: true })
  })


  it('saves the letter date without publishing or replacing policy', async () => {
    const requests = mockBackend()
    mockEntryKindParam = 'letter'
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional wishes')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Fictional letter body')
    const releaseDate = await confirmLetterSave(view)

    const entryPost = requests.find((request) => request.path === '/entries' && request.method === 'POST')
    expect(requests.filter((request) => request.path === '/entries' && request.method === 'POST')).toHaveLength(1)
    expect(entryPost?.body).toMatchObject({
      confirmed: true,
      recipient_id: 'sample_person',
      scheduled_release_date: releaseDate,
    })
    expect(requests.some((request) => request.path === '/policy')).toBe(false)
    expect(requests.filter((request) => request.path === '/entries' && request.method === 'POST')).toHaveLength(1)
  })

  it('shows a letter-specific duplicate-title message without publishing policy', async () => {
    const requests = mockBackend({ entryStatus: 409 })
    mockEntryKindParam = 'letter'
    const view = await renderEntryScreen()
    await authenticate()
    await fireEvent.changeText(view.getByLabelText('Entry title'), 'Fictional wishes')
    await fireEvent.changeText(view.getByLabelText('Entry content'), 'Fictional letter body')
    await confirmLetterSave(view)

    await waitFor(() => {
      expect(view.getByText('A letter with this title already exists.')).toBeTruthy()
    })
    expect(requests.some((request) => request.path === '/policy')).toBe(false)
  })

})
