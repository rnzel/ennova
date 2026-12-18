// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (in-app notification presentation and navigation)

import { useCallback, useState } from 'react'
import { router, useFocusEffect } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ActionButton } from '@/components/ActionButton'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors, spacing } from '@/constants/theme'

export default function NotificationsScreen() {
  const {
    notifications,
    notificationsLoading,
    notificationsError,
    refreshNotifications,
    markNotificationRead,
  } = useAppData()
  const { accessToken } = useAuth()
  const [actionError, setActionError] = useState('')

  useFocusEffect(useCallback(() => {
    void refreshNotifications()
  }, [refreshNotifications]))

  const openNotification = async (
    notificationId: string,
    destination: '/settings' | '/trustee',
    isRead: boolean,
  ) => {
    setActionError('')
    try {
      if (!isRead) await markNotificationRead(notificationId)
      router.push(destination)
    } catch {
      setActionError('This notification could not be updated. Please try again.')
    }
  }

  return (
    <AppScreen onRefresh={accessToken ? refreshNotifications : undefined}>
      <PageTitle title="Notifications" description="Updates about check-ins and your assigned Owners." />
      {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
      {!accessToken ? (
        <Panel>
          <Text style={styles.emptyTitle}>Sign in to view notifications</Text>
          <Text style={styles.copy}>Your account notifications will appear here after you sign in.</Text>
          <ActionButton label="Sign in" onPress={() => router.push('/login')} />
        </Panel>
      ) : notificationsLoading && notifications.length === 0 ? (
        <Panel><Text style={styles.copy}>Loading notifications…</Text></Panel>
      ) : notificationsError ? (
        <Panel>
          <Text accessibilityRole="alert" style={styles.error}>{notificationsError}</Text>
          <ActionButton label="Try again" variant="secondary" onPress={() => void refreshNotifications()} />
        </Panel>
      ) : notifications.length === 0 ? (
        <Panel>
          <Text style={styles.emptyTitle}>You’re all caught up</Text>
          <Text style={styles.copy}>Important check-in updates will appear here.</Text>
        </Panel>
      ) : notifications.map((notification) => {
        const isRead = Boolean(notification.read_at)
        return (
          <Panel key={notification.notification_id}>
            <View style={styles.headingRow}>
              <Text style={styles.title}>{notification.title}</Text>
              <Text style={[styles.status, isRead ? styles.read : styles.unread]}>
                {isRead ? 'Read' : 'Unread'}
              </Text>
            </View>
            <Text style={styles.copy}>{notification.body}</Text>
            <Text style={styles.date}>
              {new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
                .format(new Date(notification.created_at))}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={notification.destination === '/settings'
                ? 'Review Dead Man’s Switch settings'
                : 'Review Trustee status'}
              onPress={() => void openNotification(
                notification.notification_id,
                notification.destination,
                isRead,
              )}
              style={({ pressed }) => [styles.openAction, pressed && styles.pressed]}
            >
              <Text style={styles.openActionText}>
                {notification.destination === '/settings' ? 'Review check-in settings' : 'Review Trustee status'}
              </Text>
            </Pressable>
            {!isRead ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Mark ${notification.title} as read`}
                onPress={() => {
                  setActionError('')
                  void markNotificationRead(notification.notification_id).catch(() => {
                    setActionError('This notification could not be marked as read. Please try again.')
                  })
                }}
                style={({ pressed }) => [styles.readAction, pressed && styles.pressed]}
              >
                <Text style={styles.readActionText}>Mark as read</Text>
              </Pressable>
            ) : null}
          </Panel>
        )
      })}
    </AppScreen>
  )
}

const styles = StyleSheet.create({
  headingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  title: {
    flex: 1,
    color: colors.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  status: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  unread: { color: colors.teal },
  read: { color: colors.muted },
  copy: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
  },
  date: {
    color: colors.muted,
    fontSize: 11,
  },
  emptyTitle: {
    color: colors.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  error: {
    color: colors.danger,
    fontSize: 12,
  },
  openAction: {
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.canvas,
    paddingHorizontal: spacing.sm,
  },
  openActionText: {
    color: colors.teal,
    fontSize: 13,
    fontWeight: '700',
  },
  readAction: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  readActionText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  pressed: { opacity: 0.72 },
})
