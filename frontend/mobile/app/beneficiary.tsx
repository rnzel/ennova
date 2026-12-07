// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (beneficiary assistant entry point)

import { Link } from 'expo-router'
import { Pressable, StyleSheet, Text } from 'react-native'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { PreviewNotice } from '@/components/PreviewNotice'
import { colors, spacing } from '@/constants/theme'

export default function BeneficiaryScreen() {
  return (
    <AppScreen>
      <PageTitle
        eyebrow="BENEFICIARY ACCESS"
        title="Explore permitted memories."
        description="The owner’s Legacy Policy controls what information can be used in answers."
      />
      <PreviewNotice>
        The assistant uses information authorized by the backend policy checks. This screen does not grant access by itself.
      </PreviewNotice>
      <Link href="/assistant" asChild>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open beneficiary assistant"
          style={styles.button}
        >
          <Text style={styles.buttonText}>Open assistant</Text>
        </Pressable>
      </Link>
      <Link href="/(tabs)" asChild>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Return to home"
          style={styles.back}
        >
          <Text style={styles.backText}>Return to home</Text>
        </Pressable>
      </Link>
    </AppScreen>
  )
}

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.navy,
  },
  buttonText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '700',
  },
  back: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    marginVertical: spacing.sm,
  },
  backText: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: '700',
  },
})
