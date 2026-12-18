// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (in-app notifications screen tests)

import { fireEvent, render, waitFor } from '@testing-library/react-native'
import NotificationsScreen from '@/app/notifications'
import { router } from 'expo-router'

const mockMarkNotificationRead = jest.fn().mockResolvedValue(undefined)
const mockRefreshNotifications = jest.fn().mockResolvedValue(undefined)
const mockUseAppData = jest.fn()

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Router mock needs deferred React access.
  const React = require('react')
  return {
    router: { push: jest.fn() },
    useFocusEffect: (callback: () => void) => React.useEffect(callback, [callback]),
  }
})
jest.mock('@/context/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fictional-token' }),
}))
jest.mock('@/context/AppDataProvider', () => ({
  useAppData: () => mockUseAppData(),
}))

describe('NotificationsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockUseAppData.mockReturnValue({
      notifications: [{
        notification_id: 'notice-1',
        notification_type: 'owner_inactivity',
        title: 'Check-in overdue',
        body: 'Your seven-day check-in period has passed.',
        owner_id: 'fictional-owner',
        destination: '/settings',
        created_at: '2040-05-01T00:00:00+00:00',
        read_at: null,
      }],
      notificationsLoading: false,
      notificationsError: '',
      refreshNotifications: mockRefreshNotifications,
      markNotificationRead: mockMarkNotificationRead,
    })
  })

  it('refreshes on focus and shows notification details before opening its destination', async () => {
    const view = await render(<NotificationsScreen />)

    expect(mockRefreshNotifications).toHaveBeenCalled()
    expect(view.getByText('Your seven-day check-in period has passed.')).toBeTruthy()
    expect(view.getByText('Unread')).toBeTruthy()
    expect(view.getByText(
      new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
        .format(new Date('2040-05-01T00:00:00+00:00')),
    )).toBeTruthy()
    await fireEvent.press(view.getByRole('button', { name: 'Review Dead Man’s Switch settings' }))

    await waitFor(() => {
      expect(mockMarkNotificationRead).toHaveBeenCalledWith('notice-1')
      expect(router.push).toHaveBeenCalledWith('/settings')
    })
  })

  it('allows marking a notification as read without navigating away', async () => {
    const view = await render(<NotificationsScreen />)

    await fireEvent.press(view.getByRole('button', { name: 'Mark Check-in overdue as read' }))

    await waitFor(() => expect(mockMarkNotificationRead).toHaveBeenCalledWith('notice-1'))
    expect(router.push).not.toHaveBeenCalled()
  })

  it('shows loading, empty, and error states from the shared API state', async () => {
    mockUseAppData.mockReturnValue({
      notifications: [],
      notificationsLoading: true,
      notificationsError: '',
      refreshNotifications: mockRefreshNotifications,
      markNotificationRead: mockMarkNotificationRead,
    })
    const loading = await render(<NotificationsScreen />)
    expect(loading.getByText('Loading notifications…')).toBeTruthy()
    await loading.unmount()

    mockUseAppData.mockReturnValue({
      notifications: [],
      notificationsLoading: false,
      notificationsError: '',
      refreshNotifications: mockRefreshNotifications,
      markNotificationRead: mockMarkNotificationRead,
    })
    const empty = await render(<NotificationsScreen />)
    expect(empty.getByText('You’re all caught up')).toBeTruthy()
    await empty.unmount()

    mockUseAppData.mockReturnValue({
      notifications: [],
      notificationsLoading: false,
      notificationsError: 'Notifications could not be loaded. Please try again.',
      refreshNotifications: mockRefreshNotifications,
      markNotificationRead: mockMarkNotificationRead,
    })
    const failed = await render(<NotificationsScreen />)
    expect(failed.getByText(
      'Notifications could not be loaded. Please try again.',
    )).toBeTruthy()
    await fireEvent.press(failed.getByRole('button', { name: 'Try again' }))
    expect(mockRefreshNotifications).toHaveBeenCalled()
  })
})
