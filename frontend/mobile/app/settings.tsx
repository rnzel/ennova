// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (local preference preview)

import { useCallback, useEffect, useRef, useState, type Ref } from 'react'
import { router } from 'expo-router'
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { ActionButton } from '@/components/ActionButton'
import { DeadManSwitchPanel } from '@/components/DeadManSwitchPanel'
import { TrusteeDashboardLink } from '@/components/TrusteeDashboardLink'
import { colors } from '@/constants/theme'
import { useAuth } from '@/context/AuthProvider'
import { ApiError, apiRequest, type ApiAccount } from '@/services/api'

export default function SettingsScreen() {
  const { accessToken, username, accountRole, logout, clearRejectedSession } = useAuth()
  const [profileState, setProfileState] = useState<{
    token: string | null
    profile: ApiAccount | null
    loading: boolean
    error: string
  }>(() => ({ token: accessToken, profile: null, loading: Boolean(accessToken), error: '' }))
  const currentProfileState = profileState.token === accessToken
    ? profileState
    : { token: accessToken, profile: null, loading: Boolean(accessToken), error: '' }
  const { profile, loading: profileLoading, error: profileError } = currentProfileState
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordUpdated, setPasswordUpdated] = useState(false)
  const [passwordSaving, setPasswordSaving] = useState(false)
  const newPasswordInput = useRef<TextInputInstance>(null)
  const confirmPasswordInput = useRef<TextInputInstance>(null)
  const profileRequest = useRef<{ token: string; promise: Promise<void> } | null>(null)
  const activeToken = useRef(accessToken)

  const submitPasswordChange = async () => {
    setPasswordError('')
    setPasswordUpdated(false)
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError('Complete all password fields.')
      return
    }
    if (newPassword.length < 10 || newPassword.length > 128) {
      setPasswordError('Your new password must be 10 to 128 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.')
      return
    }
    if (!accessToken) {
      setPasswordError('Sign in again before changing your password.')
      return
    }

    setPasswordSaving(true)
    try {
      await apiRequest<{ status: string }>('/auth/change-password', {
        method: 'POST',
        token: accessToken,
        body: { current_password: currentPassword, new_password: newPassword },
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordUpdated(true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) clearRejectedSession(error)
      setPasswordError(error instanceof ApiError && error.status === 400
        ? 'Check your current password and new password requirements.'
        : 'Your password could not be changed. Please try again.')
    } finally {
      setPasswordSaving(false)
    }
  }

  const loadProfile = useCallback(async () => {
    if (!accessToken) return
    if (profileRequest.current?.token === accessToken) {
      await profileRequest.current.promise
      return
    }

    const token = accessToken
    setProfileState((current) => current.token === token
      ? { ...current, loading: true, error: '' }
      : { token, profile: null, loading: true, error: '' })
    const request = (async () => {
      try {
        const account = await apiRequest<ApiAccount>('/auth/me', { token })
        if (activeToken.current !== token) return
        setProfileState({ token, profile: account, loading: false, error: '' })
      } catch (error: unknown) {
        if (activeToken.current !== token) return
        clearRejectedSession(error)
        setProfileState((current) => ({
          token,
          profile: current.token === token ? current.profile : null,
          loading: false,
          error: 'Your account details could not be loaded.',
        }))
      }
    })()
    const requestRecord = { token, promise: request }
    profileRequest.current = requestRecord
    try {
      await request
    } finally {
      if (profileRequest.current === requestRecord) profileRequest.current = null
    }
  }, [accessToken, clearRejectedSession])

  useEffect(() => {
    activeToken.current = accessToken
  }, [accessToken])
  useEffect(() => { void loadProfile() }, [loadProfile])

  return (
    <AppScreen onRefresh={accessToken ? loadProfile : undefined}>
      <PageTitle
        title="Profile"
        description="View and manage your Ennova account."
      />
      <Panel>
        <View style={styles.profileDetails}>
          <View style={styles.detailIcon}>
            <SymbolView
              name={{ ios: 'person.fill', android: 'person', web: 'person' }}
              tintColor={colors.teal}
              size={17} style={{ alignItems: 'center', justifyContent: 'center' }} />

          </View>
          <View style={styles.detailCopy}>
            <Text style={styles.label}>USERNAME</Text>
            <Text style={styles.detailValue}>{profile?.username ?? username ?? '—'}</Text>
          </View>
        </View>
        <View style={styles.profileDetails}>
          <View style={styles.detailIcon}>
            <SymbolView
              name={{ ios: 'envelope.fill', android: 'mail', web: 'mail' }}
              tintColor={colors.teal}
              size={17} style={{ alignItems: 'center', justifyContent: 'center' }} />

          </View>
          <View style={styles.detailCopy}>
            <Text style={styles.label}>EMAIL ADDRESS</Text>
            <Text numberOfLines={2} style={styles.detailValue}>
              {profile?.email ?? (profileLoading ? 'Loading…' : 'Unavailable')}
            </Text>
          </View>
        </View>
        {profileError ? <Text style={styles.profileError}>{profileError}</Text> : null}
      </Panel>
      {accessToken && accountRole === 'owner' ? <DeadManSwitchPanel /> : null}
      <TrusteeDashboardLink />
      {accessToken ? <Panel>
        <Text style={styles.securityTitle}>Change password</Text>
        <Text style={styles.securityDescription}>Use at least 10 characters for your new password.</Text>
        <PasswordField
          label="Current password"
          onChangeText={setCurrentPassword}
          returnKeyType="next"
          onSubmitEditing={() => newPasswordInput.current?.focus()}
          textContentType="password"
          value={currentPassword}
        />
        <PasswordField
          label="New password"
          onChangeText={setNewPassword}
          inputRef={newPasswordInput}
          returnKeyType="next"
          onSubmitEditing={() => confirmPasswordInput.current?.focus()}
          textContentType="newPassword"
          value={newPassword}
        />
        <PasswordField
          label="Confirm new password"
          onChangeText={setConfirmPassword}
          inputRef={confirmPasswordInput}
          returnKeyType="done"
          onSubmitEditing={() => Keyboard.dismiss()}
          textContentType="newPassword"
          value={confirmPassword}
        />
        {passwordError ? <Text accessibilityRole="alert" style={styles.passwordError}>{passwordError}</Text> : null}
        {passwordUpdated ? <Text style={styles.passwordSuccess}>Password changed successfully.</Text> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: passwordSaving, busy: passwordSaving }}
          disabled={passwordSaving}
          onPress={() => void submitPasswordChange()}
          style={({ pressed }) => [styles.changePasswordButton, pressed && !passwordSaving && styles.buttonPressed]}
        >
          <Text style={styles.changePasswordText}>{passwordSaving ? 'Updating…' : 'Update password'}</Text>
        </Pressable>
      </Panel> : (
        <Panel>
          <Text style={styles.securityTitle}>Sign in to manage your account</Text>
          <ActionButton
            label="Sign in"
            onPress={() => router.push('/login')}
          />
        </Panel>
      )}
      {accessToken ? <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign out"
        onPress={() => {
          logout()
          router.dismissTo('/')
        }}
        style={({ pressed }) => [styles.signOut, pressed && styles.signOutPressed]}
      >
        <SymbolView
          name={{ ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' }}
          tintColor={colors.danger}
          size={18} style={{ alignItems: 'center', justifyContent: 'center' }} />

        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable> : null}
    </AppScreen>
  )
}

function PasswordField({
  label,
  onChangeText,
  textContentType,
  value,
  inputRef,
  returnKeyType,
  onSubmitEditing,
}: {
  label: string
  onChangeText: (value: string) => void
  textContentType: 'password' | 'newPassword'
  value: string
  inputRef?: Ref<TextInputInstance>
  returnKeyType: 'next' | 'done'
  onSubmitEditing: () => void
}) {
  const [visible, setVisible] = useState(false)

  return (
    <View style={styles.passwordField}>
      <Text style={styles.inputLabel}>{label}</Text>
      <View style={styles.passwordInputWrap}>
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoComplete={textContentType === 'password' ? 'current-password' : 'new-password'}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={returnKeyType}
          secureTextEntry={!visible}
          style={styles.passwordInput}
          textContentType={textContentType}
          value={value}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          accessibilityState={{ selected: visible }}
          hitSlop={8}
          onPress={() => setVisible((current) => !current)}
          style={styles.passwordVisibility}
        >
          <SymbolView
            name={{
              ios: visible ? 'eye.slash' : 'eye',
              android: visible ? 'visibility_off' : 'visibility',
              web: visible ? 'visibility_off' : 'visibility',
            }}
            tintColor={colors.muted}
            size={19} style={{ alignItems: 'center', justifyContent: 'center' }} />

        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  profileHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingBottom: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  avatar: {
    width: 54,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.cyan,
  },
  avatarText: {
    color: colors.teal,
    fontSize: 23,
    fontWeight: '800',
  },
  identity: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  profileName: {
    color: colors.navy,
    fontSize: 18,
    fontWeight: '800',
  },
  roleBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 20,
    backgroundColor: colors.cyan,
  },
  roleText: {
    color: colors.teal,
    fontSize: 9,
    fontWeight: '800',
    textTransform: 'capitalize',
    letterSpacing: 0.4,
  },
  profileDetails: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingTop: 3,
  },
  detailIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: colors.canvas,
  },
  detailCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  label: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  detailValue: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  profileError: {
    color: '#8A3434',
    fontSize: 10,
  },
  securityTitle: {
    color: colors.navy,
    fontSize: 16,
    fontWeight: '700',
  },
  securityDescription: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  inputLabel: {
    marginBottom: 6,
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  passwordField: {
    gap: 0,
  },
  passwordInputWrap: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  passwordInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingVertical: 8,
    color: colors.ink,
    fontSize: 13,
  },
  passwordVisibility: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passwordError: {
    color: colors.danger,
    fontSize: 11,
  },
  passwordSuccess: {
    color: colors.successInk,
    fontSize: 11,
    fontWeight: '600',
  },
  changePasswordButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
    borderRadius: 12,
    backgroundColor: colors.teal,
  },
  changePasswordText: {
    color: colors.surface,
    fontSize: 12,
    fontWeight: '700',
  },
  buttonPressed: {
    opacity: 0.82,
  },
  signOut: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  signOutPressed: {
    opacity: 0.75,
  },
  signOutText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '700',
  },
})
