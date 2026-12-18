// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (Trustee interface tests)

import { fireEvent, render, waitFor } from '@testing-library/react-native'
import TrusteeDashboard from '@/app/trustee'

const mockClearRejectedSession = jest.fn()

jest.mock('@/context/AuthProvider', () => ({
  useAuth: () => ({
    accessToken: 'fictional-trustee-token',
    clearRejectedSession: mockClearRejectedSession,
  }),
}))

function response(payload: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(payload) } as Response
}

describe('Trustee dashboard', () => {
  let requests: { path: string; method: string; body: unknown }[]
  let report: Record<string, unknown> | null

  beforeEach(() => {
    requests = []
    report = null
    mockClearRejectedSession.mockClear()
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    globalThis.fetch = jest.fn().mockImplementation((url: string, options: RequestInit = {}) => {
      const path = new URL(url).pathname
      const body = typeof options.body === 'string' ? JSON.parse(options.body) : null
      requests.push({ path, method: options.method ?? 'GET', body })
      if (path === '/trustee/assignments') {
        return Promise.resolve(response({
          assignments: [{
            owner_id: 'fictional-owner',
            owner_username: 'fictional_owner',
            status: report?.status === 'pending' ? 'report_pending' : 'trustee_notified',
            last_check_in_at: '2040-04-30T00:00:00+00:00',
            next_deadline_at: '2040-05-07T00:00:00+00:00',
            report,
          }],
        }))
      }
      if (path === '/trustee/owners/fictional-owner/reports') {
        report = {
          report_id: 'fictional-report',
          event_id: 'fictional-event',
          owner_id: 'fictional-owner',
          trustee_account_id: 'fictional-trustee',
          response_type: body.response_type,
          details: body.details ?? null,
          submitted_at: '2040-05-07T00:00:00+00:00',
          status: body.response_type === 'death_confirmation' ? 'pending' : 'received',
          resolved_at: null,
          resolved_by: null,
          resolution: null,
        }
        return Promise.resolve(response(report))
      }
      throw new Error(`Unexpected request: ${path}`)
    })
  })

  it('submits a death attestation as pending and never requests diary data', async () => {
    const view = await render(<TrusteeDashboard />)
    expect(await view.findByText('fictional_owner')).toBeTruthy()
    expect(
      view.getByLabelText('Submit Death Confirmation Report').props.accessibilityState.disabled,
    ).toBe(true)

    await fireEvent.changeText(
      view.getByLabelText('Death confirmation report details for fictional_owner'),
      'I believe the Owner has died; this is an attestation.',
    )
    await fireEvent.press(view.getByLabelText('Submit Death Confirmation Report'))

    await waitFor(() => {
      expect(view.getByText(/Latest response: death confirmation \(pending\)/)).toBeTruthy()
    })
    expect(requests.some((item) => item.path === '/entries')).toBe(false)
    expect(requests.some((item) => item.path.includes('/assistant'))).toBe(false)
    expect(requests.some((item) => item.path.endsWith('/reports')
      && (item.body as { response_type: string }).response_type === 'death_confirmation')).toBe(true)
    expect(view.getByText(/Only the Owner’s separate authorized testing control/)).toBeTruthy()
  })
})
