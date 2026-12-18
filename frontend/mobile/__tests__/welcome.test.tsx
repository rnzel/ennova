// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (welcome UI test)

import { fireEvent, render } from '@testing-library/react-native'
import { router } from 'expo-router'
import IndexRoute from '@/app/index'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
}))

let mockAccessToken: string | null = null

jest.mock('@/context/AuthProvider', () => ({
  useAuth: () => ({ accessToken: mockAccessToken }),
}))

describe('WelcomeScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockAccessToken = null
  })

  it('shows the ENNOVA brand and routes Get started to login', async () => {
    const view = await render(<IndexRoute />)

    expect(view.getByText('ENNOVA')).toBeTruthy()
    expect(view.getByText('Keep your memories yours.')).toBeTruthy()
    await fireEvent.press(view.getByRole('button', { name: 'Get Started' }))

    expect(router.push).toHaveBeenCalledWith('/login')
  })

  it('redirects a signed-in user away from the welcome screen', async () => {
    mockAccessToken = 'fictional-token'

    await render(<IndexRoute />)

    expect(router.replace).toHaveBeenCalledWith('/(tabs)')
  })
})
