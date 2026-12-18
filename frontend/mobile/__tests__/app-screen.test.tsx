// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (shared screen layout tests)

import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { AppScreen } from '@/components/AppScreen'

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

describe('AppScreen pull-to-refresh', () => {
  it('shows a controlled spinner and ignores another refresh until the first completes', async () => {
    let finishRefresh: (() => void) | undefined
    const onRefresh = jest.fn(() => new Promise<void>((resolve) => { finishRefresh = resolve }))
    const view = await render(<AppScreen onRefresh={onRefresh}><Text>Screen content</Text></AppScreen>)
    const refreshControl = () => view.getByTestId('app-screen-refresh-control')

    await fireEvent(refreshControl(), 'refresh')
    expect(refreshControl().props.refreshing).toBe(true)

    await fireEvent(refreshControl(), 'refresh')
    expect(onRefresh).toHaveBeenCalledTimes(1)

    await act(async () => { finishRefresh?.() })
    await waitFor(() => expect(refreshControl().props.refreshing).toBe(false))
  })

  it('shows a failure message and always stops the spinner after a rejected refresh', async () => {
    const onRefresh = jest.fn().mockRejectedValue(new Error('network failure'))
    const view = await render(<AppScreen onRefresh={onRefresh}><Text>Screen content</Text></AppScreen>)
    const refreshControl = () => view.getByTestId('app-screen-refresh-control')

    await fireEvent(refreshControl(), 'refresh')

    expect(await view.findByText('This screen could not be refreshed. Please try again.')).toBeTruthy()
    expect(refreshControl().props.refreshing).toBe(false)
  })
})
