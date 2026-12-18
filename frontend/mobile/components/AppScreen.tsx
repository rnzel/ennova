// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (shared screen layout)

import { useContext, useRef, useState, type PropsWithChildren, type ReactNode } from 'react'
import { KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaInsetsContext, SafeAreaView } from 'react-native-safe-area-context'
import { colors, spacing } from '@/constants/theme'

type AppScreenProps = PropsWithChildren<{
  scroll?: boolean
  backgroundColor?: string
  compact?: boolean
  floatingAction?: ReactNode
  contentBottomPadding?: number
  onRefresh?: () => Promise<void>
}>

export function AppScreen({
  children,
  scroll = true,
  backgroundColor = colors.canvas,
  compact = false,
  floatingAction,
  contentBottomPadding,
  onRefresh,
}: AppScreenProps) {
  const insets = useContext(SafeAreaInsetsContext)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState('')
  const refreshInProgress = useRef(false)

  const handleRefresh = async () => {
    if (!onRefresh || refreshInProgress.current) return
    refreshInProgress.current = true
    setRefreshing(true)
    setRefreshError('')
    try {
      await onRefresh()
    } catch {
      setRefreshError('This screen could not be refreshed. Please try again.')
    } finally {
      refreshInProgress.current = false
      setRefreshing(false)
    }
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.safeArea, { backgroundColor }]}>
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.keyboard}
      >
        {scroll ? (
          <ScrollView
            refreshControl={onRefresh ? (
              <RefreshControl
                colors={[colors.teal]}
                onRefresh={() => { void handleRefresh() }}
                progressBackgroundColor={colors.surface}
                refreshing={refreshing}
                tintColor={colors.teal}
              />
            ) : undefined}
            contentContainerStyle={[
              styles.content,
              compact && styles.compactContent,
              contentBottomPadding === undefined ? null : { paddingBottom: contentBottomPadding },
            ]}
            keyboardDismissMode="none"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {refreshError ? <Text accessibilityRole="alert" style={styles.refreshError}>{refreshError}</Text> : null}
            {children}
          </ScrollView>
        ) : (
          <View
            style={[
              styles.content,
              compact && styles.compactContent,
              contentBottomPadding === undefined ? null : { paddingBottom: contentBottomPadding },
            ]}
          >
            {children}
          </View>
        )}
      </KeyboardAvoidingView>
      {floatingAction ? (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <View
            pointerEvents="box-none"
            style={[styles.floatingAction, { right: spacing.md, bottom: (insets?.bottom ?? 0) + 86 }]}
          >
            {floatingAction}
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  keyboard: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  refreshError: {
    color: colors.danger,
    fontSize: 12,
  },
  compactContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 16,
  },
  floatingAction: {
    position: 'absolute',
  },
})
