// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (journal UI tests)

import { act, fireEvent, render } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { router } from 'expo-router'
import JournalScreen from '@/app/(tabs)/journal'
import { AppDataProvider } from '@/context/AppDataProvider'
import { AuthProvider, useAuth } from '@/context/AuthProvider'

function apiResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(payload),
  } as Response
}

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  router: { push: jest.fn() },
  usePathname: () => '/(tabs)/journal',
}))

describe('JournalScreen', () => {
  beforeEach(() => jest.clearAllMocks())

  it('searches the mock journal entries without visibility controls', async () => {
    const view = await render(
      <AuthProvider>
        <AppDataProvider>
          <JournalScreen />
        </AppDataProvider>
      </AuthProvider>,
    )

    await fireEvent.changeText(view.getByLabelText('Search entries'), 'garden')
    expect(view.getByText('The garden after the rain')).toBeTruthy()
    expect(view.queryByText('Sunday lunch traditions')).toBeNull()

    await fireEvent.changeText(view.getByLabelText('Search entries'), '')
    expect(view.getByText('Sunday lunch traditions')).toBeTruthy()
    expect(view.queryByText('Private')).toBeNull()
    expect(view.queryByText('Shared')).toBeNull()
    expect(view.queryByText('Restricted')).toBeNull()
  })

  it('uses the People segmented-tab styling and filters by selected entry type', async () => {
    const view = await render(
      <AuthProvider>
        <AppDataProvider>
          <JournalScreen />
        </AppDataProvider>
      </AuthProvider>,
    )
    const diaryTab = view.getByRole('button', { name: 'Diary' })
    const letterTab = view.getByRole('button', { name: 'Letter' })

    expect(diaryTab.props.accessibilityState.selected).toBe(true)
    expect(letterTab.props.accessibilityState.selected).toBe(false)
    expect(view.getByText('The garden after the rain')).toBeTruthy()

    await fireEvent.press(letterTab)

    expect(view.getByRole('button', { name: 'Diary' }).props.accessibilityState.selected).toBe(false)
    expect(view.getByRole('button', { name: 'Letter' }).props.accessibilityState.selected).toBe(true)
    expect(view.getByText('A letter for another day')).toBeTruthy()
    expect(view.queryByText('The garden after the rain')).toBeNull()
  })

  it('uses the saved entry preview in the list without fetching full details for each row', async () => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:5000'
    const token = `header.${btoa(JSON.stringify({
      sub: 'owner-1',
      owner_id: 'owner-1',
      role: 'owner',
    }))}.signature`
    const requestPaths: string[] = []
    globalThis.fetch = jest.fn().mockImplementation((url: string) => {
      const path = new URL(url).pathname
      requestPaths.push(path)
      if (path === '/auth/login') {
        return Promise.resolve(apiResponse({ access_token: token, token_type: 'Bearer' }))
      }
      if (path === '/entries') {
        return Promise.resolve(apiResponse({
          entries: [{
            entry_id: 'entry-1',
            title: 'Family gathering',
            preview: 'We shared stories at the family lunch.',
            kind: 'diary',
            created_at: '2040-01-01T00:00:00Z',
            topics: ['family'],
            mentioned_account_ids: [],
          }],
        }))
      }
      return Promise.reject(new Error(`Unexpected request: ${path}`))
    })

    let authContext: ReturnType<typeof useAuth> | null = null
    function AuthenticatedJournal() {
      authContext = useAuth()
      return <JournalScreen />
    }

    const view = await render(
      <AuthProvider>
        <AppDataProvider>
          <AuthenticatedJournal />
        </AppDataProvider>
      </AuthProvider>,
    )
    await act(async () => {
      if (!authContext) throw new Error('Auth context was not captured')
      await authContext.login('fictional-owner', 'fictional-password')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(await view.findByText('We shared stories at the family lunch.')).toBeTruthy()
    expect(requestPaths).toContain('/entries')
    expect(requestPaths.filter((path) => path.startsWith('/entries/'))).toEqual([])
  })

  it('opens the entry type chooser and closes without navigating', async () => {
    const view = await render(
      <AuthProvider>
        <AppDataProvider>
          <JournalScreen />
        </AppDataProvider>
      </AuthProvider>,
    )

    await fireEvent.press(view.getByRole('button', { name: 'Add entry' }))
    expect(view.getByText('Choose the kind of memory you want to create.')).toBeTruthy()
    expect(view.getByRole('button', { name: 'Diary Entry' })).toBeTruthy()
    expect(view.getByRole('button', { name: 'Letter of Wishes' })).toBeTruthy()
    await fireEvent.press(view.getByRole('button', { name: 'Cancel entry type selection' }))
    expect(router.push).not.toHaveBeenCalled()
    expect(view.queryByText('Choose the kind of memory you want to create.')).toBeNull()
  })

  it.each([
    ['Diary Entry', 'diary'],
    ['Letter of Wishes', 'letter'],
  ] as const)('opens the editor with %s selected', async (label, kind) => {
    const view = await render(
      <AuthProvider>
        <AppDataProvider>
          <JournalScreen />
        </AppDataProvider>
      </AuthProvider>,
    )

    await fireEvent.press(view.getByRole('button', { name: 'Add entry' }))
    await fireEvent.press(view.getByRole('button', { name: label }))
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith(`/entries/${kind}`)
  })
})
