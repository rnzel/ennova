import { useCallback } from 'react'
import { Link, router, useFocusEffect } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { AppScreen } from '@/components/AppScreen'
import { MemoryRow } from '@/components/MemoryRow'
import { WriteEntryButton } from '@/components/WriteEntryButton'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors, minimumTouchTarget, spacing } from '@/constants/theme'

export default function HomeScreen() {
  const { width, height } = useWindowDimensions()
  const compactLayout = width < 380 || height < 760 || (height > width && width / height < 0.5)
  const {
    entries,
    refreshEntries,
    entriesLoading,
    entriesError,
    inboxUnreadCount,
    refreshInboxLetters,
    notificationUnreadCount,
    refreshNotifications,
  } = useAppData()
  const { accessToken, accountRole, username } = useAuth()
  const refreshHome = useCallback(async () => {
    await Promise.all([
      accountRole === 'owner' ? refreshEntries() : Promise.resolve(),
      refreshInboxLetters(),
      refreshNotifications(),
    ])
  }, [accountRole, refreshEntries, refreshInboxLetters, refreshNotifications])

  useFocusEffect(useCallback(() => {
    void refreshInboxLetters()
    void refreshNotifications()
  }, [refreshInboxLetters, refreshNotifications]))

  const apiEntries = entries.filter((entry) => entry.source === 'api')
  const previewEntries = entries.filter((entry) => entry.source !== 'api')
  const visibleEntries = accessToken ? apiEntries : previewEntries
  const recentEntries = [...visibleEntries]
    .filter((entry) => entry.kind !== 'letter')
    .sort((left, right) => entryTimestamp(right) - entryTimestamp(left))
    .slice(0, 3)
  const dashboardLoading = (entriesLoading && apiEntries.length === 0) || (
    Boolean(accessToken) && !entriesError && entries.length > 0 && apiEntries.length === 0
  )

  return (
    <AppScreen
      backgroundColor={colors.canvas}
      compact={compactLayout}
      onRefresh={accessToken ? refreshHome : undefined}
    >
      <View style={styles.dashboardGreeting}>
        <View style={styles.greetingRow}>
          <Text numberOfLines={1} style={styles.greetingText}>Hello, {username ?? 'there'}!</Text>
          <View style={styles.headerActions}>
            <View style={styles.inboxAction}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Inbox"
                accessibilityHint={inboxUnreadCount > 0 ? `${inboxUnreadCount} unread Letters of Wishes` : undefined}
                onPress={() => router.push('/inbox')}
                style={({ pressed }) => [styles.profileMark, pressed && styles.profilePressed]}
              >
                <SymbolView
                  name={{ ios: 'envelope.fill', android: 'mail', web: 'mail' }}
                  tintColor={colors.teal}
                  size={28}
                  style={{ alignItems: 'center', justifyContent: 'center' }}
                />
              </Pressable>
              {inboxUnreadCount > 0 ? (
                <View accessibilityElementsHidden pointerEvents="none" style={styles.unreadBadge}>
                  <Text style={styles.unreadBadgeText}>
                    {inboxUnreadCount > 99 ? '99+' : inboxUnreadCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={styles.inboxAction}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Notifications"
                accessibilityHint={notificationUnreadCount > 0
                  ? `${notificationUnreadCount} unread notifications`
                  : undefined}
                onPress={() => router.push('/notifications')}
                style={({ pressed }) => [styles.profileMark, pressed && styles.profilePressed]}
              >
                <SymbolView
                  name={{ ios: 'bell.fill', android: 'notifications', web: 'notifications' }}
                  tintColor={colors.teal}
                  size={28}
                  style={{ alignItems: 'center', justifyContent: 'center' }}
                />
              </Pressable>
              {notificationUnreadCount > 0 ? (
                <View accessibilityElementsHidden pointerEvents="none" style={styles.unreadBadge}>
                  <Text style={styles.unreadBadgeText}>
                    {notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <Link href="/settings" asChild>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Open profile and settings"
                style={({ pressed }) => [styles.profileMark, pressed && styles.profilePressed]}
              >
                <SymbolView
                  name={{ ios: 'person.crop.circle.fill', android: 'account_circle', web: 'account_circle' }}
                  tintColor={colors.teal}
                  size={28}
                  style={{ alignItems: 'center', justifyContent: 'center' }}
                />
              </Pressable>
            </Link>
          </View>
        </View>
        <Text style={styles.greetingDescription}>
          Welcome to Ennova, your personal memory vault.
        </Text>
      </View>

      <View style={[styles.vaultCard, compactLayout && styles.vaultCardCompact]}>
        <View style={styles.vaultLayout}>
          <View style={styles.vaultDetails}>
            <View style={styles.vaultHeadingRow}>
              <SymbolView
                name={{ ios: 'lock.shield.fill', android: 'verified_user', web: 'verified_user' }}
                tintColor={colors.teal}
                size={22} style={{ alignItems: 'center', justifyContent: 'center' }} />

              <Text style={styles.vaultLabel}>Memory Vault</Text>
            </View>
            <View style={styles.vaultSummary}>
              <Text style={styles.entryCount}>
                {dashboardLoading || accountRole === 'beneficiary' ? '—' : visibleEntries.length}
              </Text>
              <Text style={styles.entryCountLabel}>entries</Text>
            </View>
          </View>
          {(!accessToken || accountRole === 'owner') ? <WriteEntryButton variant="home" /> : null}
        </View>
      </View>

      <View style={[styles.recentCard, compactLayout && styles.recentCardCompact]}>
        <View style={styles.recentHeader}>
          <View style={styles.recentHeadingGroup}>
            <Text style={styles.sectionHeading}>Recent Memories</Text>
          </View>
          <Link
            href="/(tabs)/journal"
            accessibilityRole="link"
            accessibilityLabel="View all recent memories"
            style={styles.viewAllLink}
          >
            View All
          </Link>
        </View>

        {accountRole === 'beneficiary' ? (
          <View style={styles.stateBox}>
            <Text style={styles.stateTitle}>Explore permitted memories</Text>
            <Text style={styles.stateDescription}>
              The owner’s policy controls which records can be used in answers.
            </Text>
            <Link href="/assistant" style={styles.retryText}>Open assistant</Link>
          </View>
        ) : dashboardLoading ? (
          <View style={styles.stateBox}>
            <Text style={styles.stateTitle}>Loading your memories</Text>
            <Text style={styles.stateDescription}>Your recent entries will appear here.</Text>
          </View>
        ) : entriesError ? (
          <>
            <View style={styles.stateBox}>
              <Text style={styles.stateTitle}>Memories couldn’t be loaded</Text>
              <Text style={styles.stateDescription}>{entriesError}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading memories"
                onPress={() => void refreshEntries()}
                style={styles.retryButton}
              >
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
            {recentEntries.map((entry) => <MemoryRow entry={entry} key={entry.id} />)}
          </>
        ) : recentEntries.length === 0 ? (
          <View style={styles.stateBox}>
            <Text style={styles.stateTitle}>
              {visibleEntries.length === 0 ? 'Your archive is ready' : 'No diary entries yet'}
            </Text>
            <Text style={styles.stateDescription}>
              {visibleEntries.length === 0
                ? 'Write your first memory to see it here.'
                : 'Your diary entries will appear here.'}
            </Text>
          </View>
        ) : (
          recentEntries.map((entry) => (
            <MemoryRow entry={entry} key={entry.id} />
          ))
        )}
      </View>

    </AppScreen>
  )
}

function entryTimestamp(entry: { createdAt?: string; date: string }) {
  const timestamp = Date.parse(entry.createdAt ?? entry.date)
  return Number.isNaN(timestamp) ? 0 : timestamp
}

const styles = StyleSheet.create({
  dashboardGreeting: {
    paddingTop: 2,
    paddingBottom: 4,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inboxAction: {
    position: 'relative',
  },
  unreadBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 17,
    height: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    paddingHorizontal: 3,
    backgroundColor: colors.danger,
  },
  unreadBadgeText: {
    color: colors.surface,
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 12,
  },
  greetingText: {
    flex: 1,
    minWidth: 0,
    color: colors.navy,
    fontSize: 25,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  greetingDescription: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  profileMark: {
    width: minimumTouchTarget,
    height: minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profilePressed: {
    opacity: 0.75,
  },
  welcome: {
    gap: 7,
    marginTop: 4,
  },
  welcomeCompact: {
    gap: 4,
    marginTop: 0,
  },
  welcomeTitle: {
    maxWidth: 360,
    color: colors.navy,
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.6,
    lineHeight: 32,
  },
  welcomeTitleCompact: {
    fontSize: 23,
    lineHeight: 28,
  },
  welcomeDescription: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  vaultCard: {
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: 18,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  vaultCardCompact: {
    padding: 14,
  },
  vaultLayout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  vaultDetails: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 4,
  },
  vaultHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  vaultLabel: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.7,
    flexShrink: 1,
  },
  vaultDescription: {
    color: '#68758A',
    fontSize: 12,
  },
  vaultSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 2,
  },
  entryCount: {
    color: '#17243A',
    fontSize: 36,
    fontWeight: '700',
    letterSpacing: -1,
  },
  entryCountLabel: {
    color: colors.muted,
    fontSize: 13,
  },
  sectionHeading: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  recentCard: {
    width: '100%',
    alignSelf: 'stretch',
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 17,
    backgroundColor: colors.surface,
  },
  recentCardCompact: {
    padding: 13,
  },
  recentHeader: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 20,
  },
  recentHeadingGroup: {
    flex: 1,
    minWidth: 0,
    gap: 4,
    alignItems: 'flex-start',
  },
  viewAllLink: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    color: colors.teal,
    fontSize: 12,
    fontWeight: '700',
  },
  stateBox: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 22,
    paddingHorizontal: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  stateTitle: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateDescription: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
  retryButton: {
    minHeight: minimumTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  retryText: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: '700',
  },
})
