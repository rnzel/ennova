import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import PeopleScreen from '@/app/(tabs)/people'
import { AppDataProvider } from '@/context/AppDataProvider'
import { AuthProvider, useAuth } from '@/context/AuthProvider'

let authContext: ReturnType<typeof useAuth> | null = null
let requests: Array<{ path: string; method: string; body?: string }> = []
function AuthCapture() { authContext = useAuth(); return null }
function response(payload: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) } as Response }
function TestApp() { return <AuthProvider><AppDataProvider><AuthCapture /><PeopleScreen /></AppDataProvider></AuthProvider> }

describe('PeopleScreen existing-account flow', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    authContext = null; requests = []
    globalThis.fetch = jest.fn().mockImplementation(async (url: string, options?: RequestInit) => {
      const path = new URL(url).pathname
      const method = options?.method ?? 'GET'
      requests.push({ path, method, body: typeof options?.body === 'string' ? options.body : undefined })
      if (path === '/auth/login') return response({ access_token: 'fictional-token', token_type: 'Bearer' })
      if (path === '/invitations/incoming' || path === '/invitations/outgoing') return response({ results: [] })
      if (path === '/accounts/search') return response({ results: [{ account_id: 'opaque-account', username: 'sister_ennova', display_name: 'sister_ennova' }] })
      if (path === '/invitations/existing') return response({ invitation_id: 'opaque-invite', person_id: 'person_abc123', status: 'pending' }, 201)
      throw new Error(`Unexpected mocked request: ${path}`)
    })
  })

  it('searches registered accounts and invites the selected account with only the relationship', async () => {
    const view = await render(<TestApp />)
    await act(async () => { if (!authContext) throw new Error('Missing auth'); await authContext.login('owner', 'fictional-password') })
    await fireEvent.press(view.getByRole('button', { name: 'Add beneficiary' }))
    await fireEvent.changeText(view.getByLabelText('Username search'), 'sister')
    await fireEvent.press(view.getByRole('button', { name: 'Search accounts' }))
    expect(await view.findByText('@sister_ennova')).toBeTruthy()
    await fireEvent.press(view.getByText('@sister_ennova'))
    await fireEvent.changeText(view.getByLabelText('Family relationship'), 'Sister')
    await fireEvent.press(view.getByRole('button', { name: 'Invite @sister_ennova' }))
    await waitFor(() => expect(view.getByText(/Invitation sent to sister_ennova/)).toBeTruthy())
    expect(requests.find((r) => r.path === '/accounts/search')).toMatchObject({ method: 'GET' })
    expect(requests.find((r) => r.path === '/invitations/existing')).toMatchObject({ method: 'POST', body: JSON.stringify({ account_id: 'opaque-account', relationship: 'Sister' }) })
  })

  it('never searches mock accounts before sign-in', async () => {
    const view = await render(<TestApp />)
    await fireEvent.press(view.getByRole('button', { name: 'Add beneficiary' }))
    await fireEvent.changeText(view.getByLabelText('Username search'), 'sister')
    await fireEvent.press(view.getByRole('button', { name: 'Search accounts' }))
    expect(await view.findByText('Sign in to search registered ENNOVA accounts.')).toBeTruthy()
    expect(requests).toHaveLength(0)
  })
})
