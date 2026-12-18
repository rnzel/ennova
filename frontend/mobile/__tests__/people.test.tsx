import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import { useEffect } from 'react'
import PeopleScreen from '@/app/(tabs)/people'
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

let authContext: ReturnType<typeof useAuth> | null = null
let requests: { path: string; method: string; body?: string }[] = []
let incomingInvitations: { invitation_id: string; owner_username: string; relationship: string; status: string; expires_at: string }[] = []
let outgoingInvitations: { invitation_id: string; username: string; person_id: string; relationship: string; status: string; expires_at: string }[] = []
let searchAccountId = 'new-account'
let loginAs: 'owner' | 'beneficiary' = 'owner'
function AuthCapture() { const context = useAuth(); useEffect(() => { authContext = context }, [context]); return null }
function response(payload: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) } as Response }
function TestApp() { return <AuthProvider><AppDataProvider><AuthCapture /><PeopleScreen /></AppDataProvider></AuthProvider> }

describe('PeopleScreen existing-account flow', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    authContext = null; requests = []; incomingInvitations = []; outgoingInvitations = []; searchAccountId = 'new-account'; loginAs = 'owner'
    globalThis.fetch = jest.fn().mockImplementation(async (url: string, options?: RequestInit) => {
      const path = new URL(url).pathname
      const method = options?.method ?? 'GET'
      requests.push({ path, method, body: typeof options?.body === 'string' ? options.body : undefined })
      if (path === '/auth/login') return response({ access_token: loginAs === 'owner' ? 'e30.eyJzdWIiOiJvd25lci1hY2NvdW50Iiwib3duZXJfaWQiOiJvd25lci1hY2NvdW50Iiwicm9sZSI6Im93bmVyIn0.sig' : 'e30.eyJzdWIiOiJiZW5lZmljaWFyeS1hY2NvdW50Iiwib3duZXJfaWQiOiJvd25lci1hY2NvdW50Iiwicm9sZSI6ImJlbmVmaWNpYXJ5In0.sig', token_type: 'Bearer' })
      if (path === '/invitations/incoming') return response({ results: incomingInvitations })
      if (path === '/invitations/outgoing') return response({ results: outgoingInvitations })
      if (path === '/auth/beneficiaries') return response({ results: [{ recipient_id: 'person_abc', account_id: 'opaque-account', username: 'sister_ennova', relationship: 'Sister', access_scope: 'MENTIONED_ONLY' }] })
      if (path === '/accounts/search') return response({ results: [{ account_id: searchAccountId, username: 'sister_ennova', display_name: 'sister_ennova' }] })
      if (path === '/invitations/existing') return response({ invitation_id: 'opaque-invite', person_id: 'person_abc123', status: 'pending' }, 201)
      throw new Error(`Unexpected mocked request: ${path}`)
    })
  })

  it('searches accounts and sends an invitation without asking for an access scope', async () => {
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('owner', 'fictional-password') })
    await fireEvent.press(view.getByRole('button', { name: 'Add beneficiary' }))
    expect(view.getByTestId('beneficiary-search-modal')).toBeTruthy()
    await fireEvent.changeText(view.getByLabelText('Username search'), 'sister')
    await fireEvent.press(view.getByRole('button', { name: 'Search accounts' }))
    await waitFor(() => expect(view.getAllByText('@sister_ennova').length).toBeGreaterThan(0))
    await fireEvent.press(view.getAllByText('@sister_ennova')[0])
    await fireEvent.changeText(view.getByLabelText('Family relationship'), 'Sister')
    expect(view.queryByText('Diary access')).toBeNull()
    await fireEvent.press(view.getByRole('button', { name: 'Invite @sister_ennova' }))
    await waitFor(() => expect(view.getByText('Invitation sent to sister_ennova.')).toBeTruthy())
    expect(requests.find((r) => r.path === '/accounts/search')).toMatchObject({ method: 'GET' })
    expect(requests.find((r) => r.path === '/invitations/existing')).toMatchObject({ method: 'POST', body: JSON.stringify({ account_id: 'new-account', relationship: 'Sister' }) })
  })

  it('refreshes invitation and beneficiary lists using the existing loaders', async () => {
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('owner', 'fictional-password') })
    expect(await view.findByText('You have not sent any invitations yet.')).toBeTruthy()
    await waitFor(() => {
      expect(requests.filter((request) => request.path === '/invitations/incoming')).toHaveLength(1)
      expect(requests.filter((request) => request.path === '/invitations/outgoing')).toHaveLength(1)
      expect(requests.filter((request) => request.path === '/auth/beneficiaries')).toHaveLength(1)
    })

    await fireEvent(view.getByTestId('app-screen-refresh-control'), 'refresh')

    await waitFor(() => {
      expect(requests.filter((request) => request.path === '/invitations/incoming')).toHaveLength(2)
      expect(requests.filter((request) => request.path === '/invitations/outgoing')).toHaveLength(2)
      expect(requests.filter((request) => request.path === '/auth/beneficiaries')).toHaveLength(2)
      expect(view.getByTestId('app-screen-refresh-control').props.refreshing).toBe(false)
    })
  })

  it('disables accounts with an active outgoing invitation', async () => {
    outgoingInvitations = [{
      invitation_id: 'pending-invite',
      username: 'sister_ennova',
      person_id: 'person_abc123',
      relationship: 'Sister',
      status: 'pending',
      expires_at: '2026-12-30T00:00:00+00:00',
    }]
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('owner', 'fictional-password') })
    await fireEvent.press(view.getByRole('button', { name: 'Add beneficiary' }))
    await fireEvent.changeText(view.getByLabelText('Username search'), 'sister')
    await fireEvent.press(view.getByRole('button', { name: 'Search accounts' }))
    const pendingAccount = await view.findByRole('button', { name: '@sister_ennova, invitation pending' })
    expect(pendingAccount.props.accessibilityState.disabled).toBe(true)
    expect(view.queryByRole('button', { name: 'Invite @sister_ennova' })).toBeNull()
    expect(requests.some((request) => request.path === '/invitations/existing')).toBe(false)
  })

  it('disables accounts that are already accepted beneficiaries', async () => {
    searchAccountId = 'opaque-account'
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('owner', 'fictional-password') })
    await fireEvent.press(view.getByRole('button', { name: 'Add beneficiary' }))
    await fireEvent.changeText(view.getByLabelText('Username search'), 'sister')
    await fireEvent.press(view.getByRole('button', { name: 'Search accounts' }))
    const beneficiary = await view.findByRole('button', { name: '@sister_ennova, already a beneficiary' })
    expect(beneficiary.props.accessibilityState.disabled).toBe(true)
    expect(view.queryByRole('button', { name: 'Invite @sister_ennova' })).toBeNull()
    expect(requests.some((request) => request.path === '/invitations/existing')).toBe(false)
  })

  it('does not render a separate accepted-beneficiaries section', async () => {
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('owner', 'fictional-password') })
    expect(await view.findByText('My Beneficiaries')).toBeTruthy()
    expect(view.queryByText('Accepted beneficiaries')).toBeNull()
    expect(view.queryByText('@sister_ennova')).toBeNull()
    expect(requests.some((request) => request.path === '/auth/beneficiaries')).toBe(true)
  })

  it('switches between sent and received invitations for owners', async () => {
    incomingInvitations = [{
      invitation_id: 'incoming-invite',
      owner_username: 'lola_owner',
      relationship: 'Daughter',
      status: 'pending',
      expires_at: '2026-12-30T00:00:00+00:00',
    }]
    outgoingInvitations = [{
      invitation_id: 'outgoing-invite',
      username: 'maria_beneficiary',
      person_id: 'person_abc123',
      relationship: 'Daughter',
      status: 'pending',
      expires_at: '2026-12-30T00:00:00+00:00',
    }]
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('owner', 'fictional-password') })
    expect(await view.findByText('maria_beneficiary')).toBeTruthy()
    await fireEvent.press(view.getByRole('button', { name: 'Shared With Me' }))
    expect(await view.findByText('lola_owner')).toBeTruthy()
    expect(view.queryByText('maria_beneficiary')).toBeNull()
  })

  it('shows received invitations for beneficiaries without requesting owner-only data', async () => {
    loginAs = 'beneficiary'
    incomingInvitations = [{
      invitation_id: 'incoming-invite',
      owner_username: 'lola_owner',
      relationship: 'Daughter',
      status: 'pending',
      expires_at: '2026-12-30T00:00:00+00:00',
    }]
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('maria', 'fictional-password') })
    expect(await view.findByText('lola_owner')).toBeTruthy()
    expect(view.getByRole('button', { name: 'You are invited' })).toBeTruthy()
    expect(view.queryByRole('button', { name: 'You invited' })).toBeNull()
    expect(requests.some((request) => request.path === '/invitations/outgoing' || request.path === '/auth/beneficiaries')).toBe(false)
  })

  it('never searches mock accounts before sign-in', async () => {
    const view = await render(<TestApp />)
    await fireEvent.press(view.getByRole('button', { name: 'Add beneficiary' }))
    await fireEvent.changeText(view.getByLabelText('Username search'), 'sister')
    await fireEvent.press(view.getByRole('button', { name: 'Search accounts' }))
    expect(await view.findByText('Sign in to search registered ENNOVA accounts.')).toBeTruthy()
    expect(requests).toHaveLength(0)
  })

  it('keeps relationship validation errors inside the keyboard-aware modal', async () => {
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('owner', 'fictional-password') })
    await fireEvent.press(view.getByRole('button', { name: 'Add beneficiary' }))
    expect(view.getByTestId('beneficiary-modal-keyboard-avoidance')).toBeTruthy()
    await fireEvent.changeText(view.getByLabelText('Username search'), 'sister')
    await fireEvent.press(view.getByRole('button', { name: 'Search accounts' }))
    await waitFor(() => expect(view.getAllByText('@sister_ennova').length).toBeGreaterThan(0))
    await fireEvent.press(view.getAllByText('@sister_ennova')[0])
    await fireEvent.press(view.getByRole('button', { name: 'Invite @sister_ennova' }))

    const modal = view.getByTestId('beneficiary-search-modal')
    expect(within(modal).getByText('Enter the family relationship.')).toBeTruthy()
    expect(view.getAllByText('Enter the family relationship.')).toHaveLength(1)
  })
})
