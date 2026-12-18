// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (released-letter Inbox UI tests)

import { fireEvent, render } from '@testing-library/react-native'
import HomeScreen from '@/app/(tabs)'
import InboxScreen from '@/app/inbox'
import ReleasedLetterScreen from '@/app/inbox/[ownerId]/[entryId]'
import type { ReleasedLetterDetail, ReleasedLetterSummary } from '@/services/api'
import { router } from 'expo-router'

const mockRefreshInboxLetters = jest.fn()
const mockRefreshNotifications = jest.fn()
const mockLoadInboxLetter = jest.fn()
const mockMarkInboxLetterRead = jest.fn()
const mockClearRejectedSession = jest.fn()
const mockSummary: ReleasedLetterSummary = {
  owner_id: 'owner-1',
  entry_id: 'letter-1',
  title: 'For Maria',
  sender_name: 'lola',
  release_date: '2040-05-01',
  read: false,
  kind: 'letter_of_wishes',
  disclaimer: 'Letters of Wishes in ENNOVA are personal messages and are not legal wills or substitutes for legally executed estate documents. ENNOVA does not provide legal advice.',
}
const mockDetail: ReleasedLetterDetail = {
  ...mockSummary,
  content: 'Dear Maria,\n\nKeep this memory close.',
}
const mockInboxContext = {
  entries: [],
  refreshEntries: jest.fn(),
  entriesLoading: false,
  entriesError: '',
  inboxLetters: [mockSummary],
  inboxUnreadCount: 2,
  inboxLoading: false,
  inboxError: '',
  refreshInboxLetters: mockRefreshInboxLetters,
  notificationUnreadCount: 3,
  refreshNotifications: mockRefreshNotifications,
  loadInboxLetter: mockLoadInboxLetter,
  markInboxLetterRead: mockMarkInboxLetterRead,
}

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest mock factories need deferred React access.
  const React = require('react')
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest mock factories need a native Text host for string links.
  const { Text } = require('react-native')
  return {
    Link: ({ children, asChild }: { children: React.ReactNode; asChild?: boolean }) => asChild
      ? children
      : React.createElement(Text, null, children),
    router: { push: jest.fn() },
    useLocalSearchParams: () => ({ ownerId: 'owner-1', entryId: 'letter-1' }),
    useFocusEffect: (callback: () => void) => React.useEffect(callback, [callback]),
    usePathname: () => '/inbox',
  }
})

jest.mock('@/context/AppDataProvider', () => ({
  useAppData: () => mockInboxContext,
}))

jest.mock('@/context/AuthProvider', () => ({
  useAuth: () => ({
    accessToken: 'fictional-token',
    accountRole: 'owner',
    username: 'maria',
    clearRejectedSession: mockClearRejectedSession,
  }),
}))

describe('Released Letters Inbox', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockLoadInboxLetter.mockResolvedValue(mockDetail)
    mockMarkInboxLetterRead.mockResolvedValue(undefined)
  })

  it('shows released-letter metadata and navigates to the selected letter', async () => {
    const view = await render(<InboxScreen />)

    expect(view.getByText('Released Letters')).toBeTruthy()
    expect(view.getByText('For Maria')).toBeTruthy()
    expect(view.getByText('From lola')).toBeTruthy()
    expect(view.getByText('Released May 1, 2040')).toBeTruthy()
    expect(view.getByText('Letter of Wishes')).toBeTruthy()
    expect(view.getByText('Unread')).toBeTruthy()
    expect(view.getByText(mockSummary.disclaimer)).toBeTruthy()

    await fireEvent.press(view.getByRole('link', {
      name: 'Open Letter of Wishes For Maria from lola',
    }))
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/inbox/[ownerId]/[entryId]',
      params: { ownerId: 'owner-1', entryId: 'letter-1' },
    })
  })

  it('shows the unread count beside the Home Inbox entry point', async () => {
    const view = await render(<HomeScreen />)
    const inbox = view.getByRole('link', { name: 'Inbox' })
    const notifications = view.getByRole('link', { name: 'Notifications' })

    expect(inbox.props.accessibilityHint).toBe('2 unread Letters of Wishes')
    expect(notifications.props.accessibilityHint).toBe('3 unread notifications')
  })

  it('shows the original paragraph formatting and marks the letter read when opened', async () => {
    const view = await render(<ReleasedLetterScreen />)

    expect(await view.findByText(mockDetail.content)).toBeTruthy()
    expect(view.getByText('From lola')).toBeTruthy()
    expect(view.getByText('Released May 1, 2040')).toBeTruthy()
    expect(view.getByText(mockDetail.disclaimer)).toBeTruthy()
    expect(mockLoadInboxLetter).toHaveBeenCalledWith('owner-1', 'letter-1')
    expect(mockMarkInboxLetterRead).toHaveBeenCalledWith('owner-1', 'letter-1')
  })

  it('does not render content when the authorized detail request fails', async () => {
    mockLoadInboxLetter.mockRejectedValue(new Error('not authorized'))
    const view = await render(<ReleasedLetterScreen />)

    expect(await view.findByText(/This released letter is unavailable/)).toBeTruthy()
    expect(view.queryByText(mockDetail.content)).toBeNull()
  })
})
