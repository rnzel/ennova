import { useEffect } from 'react'
import { router } from 'expo-router'
import { StyleSheet } from 'react-native'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import PolicyScreen from '@/app/(tabs)/policy'
import { PolicyPublishManager } from '@/components/PolicyPublishManager'
import { AppDataProvider } from '@/context/AppDataProvider'
import { AuthProvider, useAuth } from '@/context/AuthProvider'

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
}))

jest.mock('react-native/Libraries/Components/RefreshControl/RefreshControl', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest mock factories need deferred React access.
  const React = require('react')
  return {
    __esModule: true,
    default: ({ onRefresh, refreshing }: { onRefresh: () => void; refreshing: boolean }) => (
      React.createElement('RefreshControlMock', {
        onRefresh,
        refreshing,
        testID: 'app-screen-refresh-control',
      })
    ),
  }
})

let authContext: ReturnType<typeof useAuth> | null = null
let requests: { path: string; method: string; body?: unknown }[] = []

function AuthCapture({ onReady }: { onReady: (value: ReturnType<typeof useAuth>) => void }) {
  const value = useAuth()
  useEffect(() => onReady(value), [onReady, value])
  return null
}

function captureAuth(value: ReturnType<typeof useAuth>) {
  authContext = value
}

async function renderPolicy(bottomInset = 0) {
  return await render(
    <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom: bottomInset, left: 0 }}>
      <AuthProvider>
        <AppDataProvider>
          <AuthCapture onReady={captureAuth} />
          <PolicyScreen />
          <PolicyPublishManager />
        </AppDataProvider>
      </AuthProvider>
    </SafeAreaInsetsContext.Provider>,
  )
}

async function login() {
  await act(async () => {
    if (!authContext) throw new Error('Auth context was not captured')
    await authContext.login('fictional-owner', 'fictional-password')
  })
}

describe('PolicyScreen', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    authContext = null
    requests = []
    jest.clearAllMocks()
    const ownerToken = `header.${btoa(JSON.stringify({ role: 'owner', sub: 'fictional-owner', owner_id: 'fictional-owner' }))}.signature`
    globalThis.fetch = jest.fn().mockImplementation(async (url: string, options?: RequestInit) => {
      const path = new URL(url).pathname
      const method = options?.method ?? 'GET'
      const body = options?.body ? JSON.parse(String(options.body)) : undefined
      requests.push({ path, method, body })
      const payload = path === '/auth/login'
        ? { access_token: ownerToken, token_type: 'Bearer' }
        : path === '/auth/beneficiaries'
          ? { results: [{ recipient_id: 'maria', username: 'Maria' }] }
          : path === '/policy'
            ? { version: 1, status: 'active' }
            : path === '/dead-man-switch/status'
              ? {
                status: 'check_in_overdue',
                last_check_in_at: '2040-04-30T00:00:00+00:00',
                activation_at: '2040-04-30T00:00:00+00:00',
                next_deadline_at: '2040-05-07T00:00:00+00:00',
                threshold_days: 7,
                trustee_account_id: 'fictional-trustee',
                trustee_username: 'fictional_trustee',
                death_triggered_at: null,
                pending_report: null,
                reports: [],
              }
            : { entries: [] }
      return { ok: true, status: 200, text: async () => JSON.stringify(payload) } as Response
    })
  })

  it('generates readable policy from beneficiary, permission, and entry selections', async () => {
    const view = await renderPolicy()
    await login()
    await waitFor(() => expect(view.getAllByRole('button', { name: 'Maria' }).length).toBeGreaterThan(0))
    expect(view.queryByText('Default writing mode')).toBeNull()

    await fireEvent.press(view.getAllByRole('button', { name: 'Maria' })[0])
    await fireEvent.press(view.getByRole('button', { name: /Summary/ }))
    await fireEvent.press(view.getByRole('button', { name: 'Save beneficiary settings' }))
    await fireEvent.press(view.getByRole('button', { name: 'Show generated policy source' }))
    expect(view.getByText(/protocol maria:/)).toBeTruthy()
    expect(view.getByText(/allow summary/)).toBeTruthy()
    expect(view.getByText(/Maria: They can receive summaries of matching entries/)).toBeTruthy()
    expect(view.queryByText(/default writing/)).toBeNull()
    expect(view.queryByText(/custodian .* after/)).toBeNull()
    expect(view.queryByText(/trustee is/)).toBeNull()
  })

  it('shows read-only Dead Man’s Switch status and links to its settings', async () => {
    const view = await renderPolicy()
    await login()

    expect(await view.findByText('Status: Check-in overdue')).toBeTruthy()
    expect(view.getByText('Assigned Trustee: fictional_trustee')).toBeTruthy()
    expect(view.getByText(/Missed check-ins and Trustee reports do not activate Legacy Mode/)).toBeTruthy()
    expect(requests.some((request) => request.path === '/dead-man-switch/status' && request.method === 'GET')).toBe(true)

    await fireEvent.press(view.getByRole('button', { name: 'Manage check-ins and Trustee in Settings' }))
    expect(router.push).toHaveBeenCalledWith('/settings')
    expect(requests.some((request) => request.path.startsWith('/dead-man-switch/') && request.method !== 'GET')).toBe(false)
  })

  it('keeps the end of the page scrollable above the floating tab bar', async () => {
    const view = await renderPolicy(34)
    await login()
    await waitFor(() => expect(view.getByText('Status: Check-in overdue')).toBeTruthy())
    const scrollView = view.getByTestId('app-screen-refresh-control').parent
    if (!scrollView) throw new Error('Refresh control is not inside the policy scroll view')
    const contentStyle = StyleSheet.flatten(scrollView.props.contentContainerStyle)

    expect(contentStyle.paddingBottom).toBeGreaterThan(100)
  })

  it('does not expose a letter release-date setting in the Policy Maker', async () => {
    const view = await renderPolicy()
    await login()
    expect(view.queryByLabelText('Release date')).toBeNull()
    expect(view.getByText(/Individual letters keep their own release date in the Letter Composer/)).toBeTruthy()
  })

  it('reloads beneficiary choices on pull-to-refresh', async () => {
    const view = await renderPolicy()
    await login()
    await waitFor(() => {
      expect(view.getAllByRole('button', { name: 'Maria' }).length).toBeGreaterThan(0)
      expect(requests.filter((request) => request.path === '/auth/beneficiaries')).toHaveLength(1)
    })

    await fireEvent(view.getByTestId('app-screen-refresh-control'), 'refresh')

    await waitFor(() => {
      expect(requests.filter((request) => request.path === '/auth/beneficiaries')).toHaveLength(2)
      expect(view.getByTestId('app-screen-refresh-control').props.refreshing).toBe(false)
    })
  })

  it('sends policy only after confirming the generated source', async () => {
    const view = await renderPolicy()
    await login()
    await waitFor(() => expect(view.getAllByRole('button', { name: 'Maria' }).length).toBeGreaterThan(0))
    await fireEvent.press(view.getAllByRole('button', { name: 'Maria' })[0])
    await fireEvent.press(view.getByRole('button', { name: /Summary/ }))
    await fireEvent.press(view.getByRole('button', { name: 'Save beneficiary settings' }))
    expect(view.getByText(/Plain-language summary/)).toBeTruthy()
    expect(view.getByText(/Prolog denies access by default/)).toBeTruthy()
    await fireEvent.press(view.getByRole('button', { name: 'Review and publish policy' }))
    expect(view.getByText(/This replaces the whole active policy/)).toBeTruthy()
    expect(requests.some((request) => request.path === '/policy' && request.method === 'PUT')).toBe(false)

    await fireEvent.press(view.getByRole('button', { name: 'Confirm and replace complete policy' }))
    await waitFor(() => expect(view.getByText('Policy saved successfully.')).toBeTruthy())
    const publication = requests.find((request) => request.path === '/policy' && request.method === 'PUT')
    expect(publication?.body).toEqual({ source: expect.stringContaining('allow summary') })
    expect(JSON.stringify(publication?.body)).not.toContain('default writing')
  })
})
