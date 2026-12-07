import { useEffect } from 'react'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import PolicyScreen from '@/app/(tabs)/policy'
import { PolicyPublishManager } from '@/components/PolicyPublishManager'
import { AppDataProvider } from '@/context/AppDataProvider'
import { AuthProvider, useAuth } from '@/context/AuthProvider'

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

async function renderPolicy() {
  return await render(
    <AuthProvider>
      <AppDataProvider>
        <AuthCapture onReady={captureAuth} />
        <PolicyScreen />
        <PolicyPublishManager />
      </AppDataProvider>
    </AuthProvider>,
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
    globalThis.fetch = jest.fn().mockImplementation(async (url: string, options?: RequestInit) => {
      const path = new URL(url).pathname
      const method = options?.method ?? 'GET'
      const body = options?.body ? JSON.parse(String(options.body)) : undefined
      requests.push({ path, method, body })
      const payload = path === '/auth/login'
        ? { access_token: 'fictional-token', token_type: 'Bearer' }
        : path === '/auth/beneficiaries'
          ? { results: [{ recipient_id: 'maria', username: 'Maria' }] }
          : path === '/policy'
            ? { version: 1, status: 'active' }
            : { entries: [] }
      return { ok: true, status: 200, text: async () => JSON.stringify(payload) } as Response
    })
  })

  it('generates readable policy from beneficiary, permission, and entry selections', async () => {
    const view = await renderPolicy()
    await login()
    await waitFor(() => expect(view.getAllByRole('button', { name: 'Maria' }).length).toBeGreaterThan(0))

    await fireEvent.press(view.getByRole('button', { name: /^Summary/ }))
    await fireEvent.press(view.getByRole('button', { name: 'Show advanced policy language' }))
    expect(view.getByText(/protocol maria:/)).toBeTruthy()
    expect(view.getByText(/allow summary/)).toBeTruthy()
  })

  it('does not expose a letter release-date setting in the Policy Maker', async () => {
    const view = await renderPolicy()
    await login()
    expect(view.queryByLabelText('Release date')).toBeNull()
    expect(view.getByText(/Individual letters keep their own release date in the Letter Composer/)).toBeTruthy()
  })

  it('sends policy only after confirming the generated source', async () => {
    const view = await renderPolicy()
    await login()
    await waitFor(() => expect(view.getAllByRole('button', { name: 'Maria' }).length).toBeGreaterThan(0))
    await fireEvent.press(view.getByRole('button', { name: /^Summary/ }))
    await fireEvent.press(view.getByRole('button', { name: 'Review and publish policy' }))
    expect(view.getByText(/This replaces the whole active policy/)).toBeTruthy()
    expect(requests.some((request) => request.path === '/policy' && request.method === 'PUT')).toBe(false)

    await fireEvent.press(view.getByRole('button', { name: 'Confirm and replace complete policy' }))
    await waitFor(() => expect(view.getByText('Policy saved successfully.')).toBeTruthy())
    const publication = requests.find((request) => request.path === '/policy' && request.method === 'PUT')
    expect(publication?.body).toEqual({ source: expect.stringContaining('allow summary') })
  })
})
