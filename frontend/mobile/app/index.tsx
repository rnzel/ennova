// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (intro UI)

import { router, useFocusEffect } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useCallback } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { AppScreen } from '@/components/AppScreen'
import { ActionButton } from '@/components/ActionButton'
import { Brand } from '@/components/Brand'
import { colors, spacing } from '@/constants/theme'
import { useAuth } from '@/context/AuthProvider'

export default function IndexRoute() {
  const { accessToken, isLoading } = useAuth()

  useFocusEffect(useCallback(() => {
    if (accessToken) router.replace('/(tabs)')
  }, [accessToken]))

  if (isLoading || accessToken) {
    return (
      <AppScreen>
        <View style={styles.loading}>
          <ActivityIndicator color={colors.teal} size="large" />
          <Text style={styles.loadingText}>Opening your vault…</Text>
        </View>
      </AppScreen>
    )
  }

  return (
    <>
      <StatusBar style="dark" />
      <AppScreen>
        <View style={styles.heroCard}>
          <View style={styles.brandRow}>
            <Brand />
          </View>
          <Text style={styles.headline}>Keep your memories yours.</Text>
          <Text style={styles.description}>
            Write privately, decide what may be shared, and leave clear guidance for the people who
            matter to you.
          </Text>
          <ActionButton
            label="Get Started"
            onPress={() => router.push('/login')}
            style={styles.action}
            labelStyle={styles.actionLabel}
          />
        </View>
      </AppScreen>
    </>
  )
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    color: colors.muted,
    fontSize: 13,
  },
  brandRow: {
    minHeight: 44,
    justifyContent: 'center',
  },
  heroCard: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  iconWrap: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: colors.cyan,
  },
  eyebrow: {
    color: colors.teal,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  headline: {
    maxWidth: 380,
    color: colors.navy,
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -1,
    lineHeight: 40,
  },
  description: {
    maxWidth: 420,
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  action: {
    alignSelf: 'flex-start',
    minWidth: 150,
    marginTop: 10,
    backgroundColor: colors.teal,
    borderColor: colors.teal,
  },
  actionLabel: {
    color: colors.surface,
  },
  promiseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  promiseNumber: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    backgroundColor: colors.cyan,
  },
  promiseNumberText: {
    color: colors.teal,
    fontSize: 10,
    fontWeight: '800',
  },
  promiseText: {
    flex: 1,
    color: colors.muted,
    fontSize: 11,
    lineHeight: 16,
  },
})
