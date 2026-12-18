import type { ReactNode } from 'react'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { useEffect } from 'react'
import EntryDetailScreen from '@/app/entries/[id]'
import { AppDataProvider } from '@/context/AppDataProvider'
import { AuthProvider, useAuth } from '@/context/AuthProvider'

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

jest.mock('expo-router', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- The router mock resolves React Native lazily.
  Link: ({ children }: { children: ReactNode }) => require('react').createElement(require('react-native').Text, null, children),
  useLocalSearchParams: () => ({ id: 'fictional-letter' }),
}))

let authContext: ReturnType<typeof useAuth> | null = null
let requests: string[] = []
let detailMode: 'success' | 'failure' | 'deferred' = 'success'
let finishDetail: ((response: Response) => void) | null = null
let mockEntryKind: 'diary' | 'letter' = 'letter'
let mockMentionIds: string[] = []
let mockLightFix = false

function AuthCapture() {
  const context = useAuth()
  useEffect(() => { authContext = context }, [context])
  return null
}
function response(payload: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) } as Response
}
function TestApp() {
  return <AuthProvider><AppDataProvider><AuthCapture /><EntryDetailScreen /></AppDataProvider></AuthProvider>
}

describe('EntryDetailScreen', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    authContext = null
    requests = []
    detailMode = 'success'
    finishDetail = null
    mockEntryKind = 'letter'
    mockMentionIds = []
    mockLightFix = false
    const token = `header.${btoa(JSON.stringify({ role: 'owner', sub: 'owner-id', owner_id: 'owner-id' }))}.signature`
    globalThis.fetch = jest.fn().mockImplementation((url: string) => {
      const path = new URL(url).pathname
      requests.push(path)
      if (path === '/auth/login') return Promise.resolve(response({ access_token: token, token_type: 'Bearer' }))
      if (path === '/entries') return Promise.resolve(response({ entries: [{
        entry_id: 'fictional-letter', title: 'A Letter for Maria', kind: mockEntryKind, created_at: '2040-01-01T00:00:00Z', topics: ['family'], disclaimer: 'Fictional backend disclaimer.',
      }] }))
      if (path === '/entries/fictional-letter') {
        if (detailMode === 'failure') return Promise.resolve(response({ code: 'not_found' }, 404))
        const payload = { entry_id: 'fictional-letter', kind: mockEntryKind, created_at: '2040-01-01T00:00:00Z', content: 'Complete original saved letter text.', topics: ['family'], title: 'A Letter for Maria', recipient: 'maria', release_date: '2045-04-03', mentioned_account_ids: mockMentionIds, disclaimer: 'Fictional backend disclaimer.', ...(mockLightFix ? { writing_mode: 'light_fix', processed_content: 'Lightly corrected entry text.' } : {}) }
        if (detailMode === 'deferred') return new Promise((resolve) => { finishDetail = resolve })
        return Promise.resolve(response(payload))
      }
      throw new Error(`Unexpected request: ${path}`)
    })
  })

  async function signIn(view: Awaited<ReturnType<typeof render>>) {
    await act(async () => {
      if (!authContext) throw new Error('Auth context was not captured')
      await authContext.login('fictional-owner', 'fictional-password')
    })
    return view
  }

  it('loads and displays full saved content and letter metadata on open', async () => {
    const view = await render(<TestApp />)
    await signIn(view)

    expect(await view.findByText('Complete original saved letter text.')).toBeTruthy()
    expect(view.getByText('A Letter for Maria')).toBeTruthy()
    expect(view.getByText('Recipient: maria')).toBeTruthy()
    expect(view.getByText('Release date: 2045-04-03')).toBeTruthy()
    expect(requests).toContain('/entries/fictional-letter')
    expect(requests).toContain('/entries')
  })

  it('shows Light Fix by default and lets the owner reveal and hide the original', async () => {
    mockLightFix = true
    const view = await render(<TestApp />)
    await signIn(view)

    expect(await view.findByText('Lightly corrected entry text.')).toBeTruthy()
    expect(view.queryByText('Complete original saved letter text.')).toBeNull()
    await fireEvent.press(view.getByRole('button', { name: 'View Original Text' }))
    expect(view.getByText('Complete original saved letter text.')).toBeTruthy()
    await fireEvent.press(view.getByRole('button', { name: 'Show light fix' }))
    expect(view.getByText('Lightly corrected entry text.')).toBeTruthy()
  })

  it('shows persisted account references when reopening a diary entry', async () => {
    mockEntryKind = 'diary'
    mockMentionIds = ['account-sister', 'account-brother']
    const view = await render(<TestApp />)
    await signIn(view)

    expect(await view.findByText('Mentioned accounts · no access granted')).toBeTruthy()
    expect(view.getByText('account-sister')).toBeTruthy()
    expect(view.getByText('account-brother')).toBeTruthy()
  })

  it('reloads cached entry detail on pull-to-refresh', async () => {
    const view = await render(<TestApp />)
    await signIn(view)
    expect(await view.findByText('Complete original saved letter text.')).toBeTruthy()

    await fireEvent(view.getByTestId('app-screen-refresh-control'), 'refresh')

    await waitFor(() => {
      expect(requests.filter((path) => path === '/entries/fictional-letter')).toHaveLength(2)
      expect(view.getByTestId('app-screen-refresh-control').props.refreshing).toBe(false)
    })
  })

  it('keeps cached entry content visible and reports refresh failure', async () => {
    const view = await render(<TestApp />)
    await signIn(view)
    expect(await view.findByText('Complete original saved letter text.')).toBeTruthy()
    detailMode = 'failure'

    await fireEvent(view.getByTestId('app-screen-refresh-control'), 'refresh')

    expect(await view.findByText('This entry could not be found in your journal.')).toBeTruthy()
    expect(view.getByText('Complete original saved letter text.')).toBeTruthy()
    expect(view.getByTestId('app-screen-refresh-control').props.refreshing).toBe(false)
  })

  it('shows a loading state until the detail response arrives', async () => {
    detailMode = 'deferred'
    const view = await render(<TestApp />)
    await signIn(view)
    expect(await view.findByText('Loading entry content…')).toBeTruthy()
    await waitFor(() => {
      expect(view.getByRole('header', { name: 'A Letter for Maria' })).toBeTruthy()
      expect(view.getByText('Topics: family')).toBeTruthy()
    })
    expect(view.getByLabelText('Loading entry content')).toBeTruthy()
    expect(view.queryByLabelText('Back to all entries')).toBeNull()
    await act(async () => { finishDetail?.(response({ entry_id: 'fictional-letter', kind: 'letter', created_at: '2040-01-01T00:00:00Z', content: 'Loaded after delay.', topics: [], title: 'Delayed letter', recipient: 'maria', release_date: '2045-04-03' })) })
    expect(await view.findByText('Loaded after delay.')).toBeTruthy()
  })

  it('shows a retrieval error and retry action instead of empty content on failure', async () => {
    detailMode = 'failure'
    const view = await render(<TestApp />)
    await signIn(view)
    expect(await view.findByText('This entry could not be found in your journal.')).toBeTruthy()
    expect(view.getByRole('button', { name: 'Retry loading entry' })).toBeTruthy()
    expect(view.queryByText(/Entry content is unavailable/)).toBeNull()
  })
})
