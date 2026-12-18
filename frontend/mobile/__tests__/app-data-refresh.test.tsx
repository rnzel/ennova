// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (shared entry loading tests)

import { act, render } from '@testing-library/react-native'
import { useEffect } from 'react'
import { Text, View } from 'react-native'
import { AppDataProvider, useAppData } from '@/context/AppDataProvider'
import { AuthProvider, useAuth } from '@/context/AuthProvider'

let authContext: ReturnType<typeof useAuth> | null = null
let appData: ReturnType<typeof useAppData> | null = null
let entryRequests = 0
let failEntries = false
let deferEntries = false
let finishEntries: ((response: Response) => void) | null = null
let inboxRequests = 0
let failInbox = false
let deferInbox = false
let finishInbox: ((response: Response) => void) | null = null

const releasedLetter = {
  owner_id: 'owner-1',
  entry_id: 'letter-1',
  title: 'For Maria',
  sender_name: 'lola',
  release_date: '2040-05-01',
  read: false,
  kind: 'letter_of_wishes',
  disclaimer: 'Letters of Wishes are personal messages.',
}

function response(payload: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) } as Response
}

function CaptureContexts() {
  const auth = useAuth()
  const data = useAppData()
  useEffect(() => { authContext = auth }, [auth])
  useEffect(() => { appData = data }, [data])
  return (
    <View>
      <Text>{data.entries.map((entry) => entry.title).join(',')}</Text>
      {data.entriesError ? <Text>{data.entriesError}</Text> : null}
      <Text>{data.inboxLetters.map((letter) => letter.title).join(',')}</Text>
      <Text>Unread: {data.inboxUnreadCount}</Text>
      {data.inboxError ? <Text>{data.inboxError}</Text> : null}
    </View>
  )
}

function TestApp() {
  return <AuthProvider><AppDataProvider><CaptureContexts /></AppDataProvider></AuthProvider>
}

describe('AppDataProvider entry refresh', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    authContext = null
    appData = null
    entryRequests = 0
    failEntries = false
    deferEntries = false
    finishEntries = null
    inboxRequests = 0
    failInbox = false
    deferInbox = false
    finishInbox = null
    const token = `header.${btoa(JSON.stringify({ role: 'owner', sub: 'fictional-owner', owner_id: 'fictional-owner' }))}.signature`
    globalThis.fetch = jest.fn().mockImplementation((url: string) => {
      const path = new URL(url).pathname
      if (path === '/auth/login') return Promise.resolve(response({ access_token: token, token_type: 'Bearer' }))
      if (path === '/entries') {
        entryRequests += 1
        if (deferEntries) return new Promise((resolve) => { finishEntries = resolve })
        if (failEntries) return Promise.resolve(response({ code: 'unavailable' }, 503))
        return Promise.resolve(response({ entries: [{
          entry_id: 'cached-entry',
          kind: 'diary',
          created_at: '2040-01-01T00:00:00Z',
          topics: ['family'],
          title: 'Cached memory',
          mentioned_account_ids: [],
        }] }))
      }
      if (path === '/inbox/letters') {
        inboxRequests += 1
        if (deferInbox) return new Promise((resolve) => { finishInbox = resolve })
        if (failInbox) return Promise.resolve(response({ code: 'unavailable' }, 503))
        return Promise.resolve(response({ letters: [releasedLetter], unread_count: 1 }))
      }
      if (path === '/inbox/letters/owner-1/letter-1/read') {
        return Promise.resolve(response({ status: 'read' }))
      }
      throw new Error(`Unexpected request: ${path}`)
    })
  })

  async function signIn() {
    await act(async () => {
      if (!authContext) throw new Error('Auth context was not captured')
      await authContext.login('fictional-owner', 'fictional-password')
    })
  }

  it('keeps cached entries visible and reports a safe error when refresh fails', async () => {
    const view = await render(<TestApp />)
    await signIn()
    expect(await view.findByText('Cached memory')).toBeTruthy()
    failEntries = true

    await act(async () => {
      if (!appData) throw new Error('App data context was not captured')
      await appData.refreshEntries()
    })

    expect(view.getByText('Cached memory')).toBeTruthy()
    expect(view.getByText('Entries could not be loaded. Please try again.')).toBeTruthy()
  })

  it('coalesces overlapping entry-list refresh requests', async () => {
    const view = await render(<TestApp />)
    await signIn()
    expect(await view.findByText('Cached memory')).toBeTruthy()
    deferEntries = true

    let firstRequest: Promise<void> | undefined
    let secondRequest: Promise<void> | undefined
    await act(async () => {
      if (!appData) throw new Error('App data context was not captured')
      firstRequest = appData.refreshEntries()
      secondRequest = appData.refreshEntries()
      await Promise.resolve()
    })
    expect(entryRequests).toBe(2)

    await act(async () => {
      finishEntries?.(response({ entries: [{
        entry_id: 'cached-entry',
        kind: 'diary',
        created_at: '2040-01-01T00:00:00Z',
        topics: ['family'],
        title: 'Cached memory',
        mentioned_account_ids: [],
      }] }))
      await Promise.all([firstRequest, secondRequest])
    })
  })

  it('coalesces Inbox refreshes, retains cached letters on failure, and updates read count', async () => {
    const view = await render(<TestApp />)
    await signIn()
    deferInbox = true

    let firstRequest: Promise<void> | undefined
    let secondRequest: Promise<void> | undefined
    await act(async () => {
      if (!appData) throw new Error('App data context was not captured')
      firstRequest = appData.refreshInboxLetters()
      secondRequest = appData.refreshInboxLetters()
      await Promise.resolve()
    })
    expect(inboxRequests).toBe(1)

    await act(async () => {
      finishInbox?.(response({ letters: [releasedLetter], unread_count: 1 }))
      await Promise.all([firstRequest, secondRequest])
    })
    expect(view.getByText('For Maria')).toBeTruthy()
    expect(view.getByText('Unread: 1')).toBeTruthy()

    await act(async () => {
      if (!appData) throw new Error('App data context was not captured')
      await appData.markInboxLetterRead('owner-1', 'letter-1')
    })
    expect(view.getByText('Unread: 0')).toBeTruthy()

    deferInbox = false
    failInbox = true
    await act(async () => {
      if (!appData) throw new Error('App data context was not captured')
      await appData.refreshInboxLetters()
    })
    expect(view.getByText('For Maria')).toBeTruthy()
    expect(view.getByText('Released letters could not be loaded. Please try again.')).toBeTruthy()
  })
})
