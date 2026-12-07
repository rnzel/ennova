// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (beneficiary assistant navigation test)

import type { ReactNode } from 'react'
import { render } from '@testing-library/react-native'
import BeneficiaryScreen from '@/app/beneficiary'

jest.mock('expo-router', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) =>
    require('react').createElement(
      // Jest hoists this factory, so use runtime requires instead of imports.
      require('react-native').View,
      { testID: `link-${href}` },
      children,
    ),
}))

describe('BeneficiaryScreen', () => {
  it('offers navigation to the policy-authorized assistant without mock shared entries', async () => {
    const view = await render(<BeneficiaryScreen />)

    expect(view.getByTestId('link-/assistant')).toBeTruthy()
    expect(view.getByRole('link', { name: 'Open beneficiary assistant' })).toBeTruthy()
    expect(view.getByText(/Legacy Policy controls/i)).toBeTruthy()
    expect(view.queryByText(/sample entries labelled Shared/i)).toBeNull()
  })
})
