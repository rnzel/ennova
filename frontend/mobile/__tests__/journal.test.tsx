// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (journal UI tests)

import { fireEvent, render } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { router } from 'expo-router'
import JournalScreen from '@/app/(tabs)/journal'
import { AppDataProvider } from '@/context/AppDataProvider'
import { AuthProvider } from '@/context/AuthProvider'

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
