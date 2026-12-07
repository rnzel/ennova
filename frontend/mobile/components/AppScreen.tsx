// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (shared screen layout)

import { useContext, type PropsWithChildren, type ReactNode } from 'react'
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaInsetsContext, SafeAreaView } from 'react-native-safe-area-context'
import { colors, spacing } from '@/constants/theme'

type AppScreenProps = PropsWithChildren<{
  scroll?: boolean
  backgroundColor?: string
  compact?: boolean
  floatingAction?: ReactNode
  contentBottomPadding?: number
}>

export function AppScreen({
  children,
  scroll = true,
  backgroundColor = colors.canvas,
  compact = false,
  floatingAction,
  contentBottomPadding,
}: AppScreenProps) {
  const insets = useContext(SafeAreaInsetsContext)
  return (
    <SafeAreaView edges={['top']} style={[styles.safeArea, { backgroundColor }]}>
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.keyboard}
      >
        {scroll ? (
          <ScrollView
            contentContainerStyle={[
              styles.content,
              compact && styles.compactContent,
              contentBottomPadding === undefined ? null : { paddingBottom: contentBottomPadding },
            ]}
            keyboardDismissMode="none"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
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
