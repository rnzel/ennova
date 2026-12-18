// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (home UI tests)

import { fireEvent, render } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { router } from 'expo-router'
import HomeScreen from '@/app/(tabs)'
import { AppDataProvider } from '@/context/AppDataProvider'
import { AuthProvider } from '@/context/AuthProvider'

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest mock factories need deferred React access.
  const React = require('react')
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest mock factories need a native Text host for string links.
  const { Text } = require('react-native')
  return {
    Link: ({ children, asChild }: { children: ReactNode; asChild?: boolean }) => asChild
      ? children
      : React.createElement(Text, null, children),
    router: { push: jest.fn() },
    usePathname: () => '/(tabs)',
    useFocusEffect: (callback: () => void) => React.useEffect(callback, [callback]),
  }
})

describe('HomeScreen inbox entry point', () => {
  beforeEach(() => jest.clearAllMocks())

  it('shows accessible Inbox and Profile actions and routes Inbox to its screen', async () => {
    const view = await render(
      <AuthProvider>
        <AppDataProvider>
          <HomeScreen />
        </AppDataProvider>
      </AuthProvider>,
    )

    expect(view.getByRole('link', { name: 'Inbox' })).toBeTruthy()
    expect(view.getByRole('link', { name: 'Open profile and settings' })).toBeTruthy()
    await fireEvent.press(view.getByRole('link', { name: 'Inbox' }))

    expect(router.push).toHaveBeenCalledWith('/inbox')
    expect(view.queryByText('0')).toBeNull()
  })

  it('routes the Notifications action to its in-app page', async () => {
    const view = await render(
      <AuthProvider>
        <AppDataProvider>
          <HomeScreen />
        </AppDataProvider>
      </AuthProvider>,
    )

    await fireEvent.press(view.getByRole('link', { name: 'Notifications' }))

    expect(router.push).toHaveBeenCalledWith('/notifications')
  })
})
