// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (profile screen tests)

import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { useEffect } from 'react'
import SettingsScreen from '@/app/settings'
import { AuthProvider, useAuth } from '@/context/AuthProvider'

jest.mock('expo-router', () => ({ router: { dismissTo: jest.fn() } }))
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
let profileRequests = 0
let checkInRequests = 0

function AuthCapture() {
  const context = useAuth()
  useEffect(() => { authContext = context }, [context])
  return null
}

function response(payload: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(payload) } as Response
}

function statusPayload(lastCheckIn = '2040-04-30T00:00:00+00:00') {
  return {
    status: 'active',
    last_check_in_at: lastCheckIn,
    activation_at: '2040-04-30T00:00:00+00:00',
    next_deadline_at: '2040-05-07T00:00:00+00:00',
    threshold_days: 7,
    trustee_account_id: 'fictional-trustee',
    trustee_username: 'fictional_trustee',
    death_triggered_at: null,
    pending_report: null,
    reports: [],
  }
}

function TestApp() {
  return <AuthProvider><AuthCapture /><SettingsScreen /></AuthProvider>
}

describe('Profile pull-to-refresh', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    authContext = null
    profileRequests = 0
    checkInRequests = 0
    const token = `header.${btoa(JSON.stringify({ role: 'owner', sub: 'fictional-owner', owner_id: 'fictional-owner' }))}.signature`
    globalThis.fetch = jest.fn().mockImplementation((url: string) => {
      const path = new URL(url).pathname
      if (path === '/auth/login') return Promise.resolve(response({ access_token: token, token_type: 'Bearer' }))
      if (path === '/auth/me') {
        profileRequests += 1
        return Promise.resolve(response({
          account_id: 'fictional-owner',
          username: 'fictional_owner',
          email: 'owner@example.test',
          owner_id: 'fictional-owner',
          person_id: null,
          role: 'owner',
        }))
      }
      if (path === '/dead-man-switch/status') {
        return Promise.resolve(response(statusPayload(
          checkInRequests ? '2040-05-01T00:00:00+00:00' : '2040-04-30T00:00:00+00:00',
        )))
      }
      if (path === '/trustee/assignments') {
        return Promise.resolve(response({ assignments: [] }))
      }
      if (path === '/dead-man-switch/check-in') {
        checkInRequests += 1
        return Promise.resolve(response({
          status: 'active',
          last_check_in_at: '2040-05-01T00:00:00+00:00',
        }))
      }
      throw new Error(`Unexpected request: ${path}`)
    })
  })

  it('reloads account data without losing the cached profile', async () => {
    const view = await render(<TestApp />)
    await act(async () => {
      if (!authContext) throw new Error('Auth context was not captured')
      await authContext.login('fictional_owner', 'fictional-password')
    })
    expect(await view.findByText('owner@example.test')).toBeTruthy()
    await waitFor(() => expect(profileRequests).toBe(1))

    await fireEvent(view.getByTestId('app-screen-refresh-control'), 'refresh')

    await waitFor(() => {
      expect(profileRequests).toBe(2)
      expect(view.getByText('owner@example.test')).toBeTruthy()
      expect(view.getByTestId('app-screen-refresh-control').props.refreshing).toBe(false)
    })
  })

  it('records an explicit check-in and refreshes the displayed server time', async () => {
    const view = await render(<TestApp />)
    await act(async () => {
      if (!authContext) throw new Error('Auth context was not captured')
      await authContext.login('fictional_owner', 'fictional-password')
    })
    expect(await view.findByText(/Last successful check-in:/)).toBeTruthy()
    await fireEvent.press(view.getByLabelText('I’m Safe — Check In'))
    await waitFor(() => {
      expect(checkInRequests).toBe(1)
      expect(view.getByText('Check-in recorded using server time.')).toBeTruthy()
    })
  })
})
