import { router, usePathname, useSegments } from 'expo-router'
import { useRef, useState } from 'react'
import { Animated, Pressable, StyleSheet, useWindowDimensions } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors, spacing } from '@/constants/theme'
import { useAuth } from '@/context/AuthProvider'

export function FloatingChatWidget() {
  const { accountRole, accessToken } = useAuth()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const segments = useSegments()
  const { width, height } = useWindowDimensions()
  const [transitioning, setTransitioning] = useState(false)
  const circleScale = useRef(new Animated.Value(1)).current

  if (!accessToken || !accountRole || pathname === '/assistant' || segments[0] === '(tabs)') return null

  const buttonBottom = insets.bottom + 14
  const expandTo = Math.hypot(width, height) / 58 * 2

  const openAssistant = () => {
    if (transitioning) return
    setTransitioning(true)
    router.push('/assistant')
    Animated.timing(circleScale, {
      toValue: expandTo,
      duration: 380,
      useNativeDriver: true,
    }).start(() => {
      circleScale.setValue(1)
      setTransitioning(false)
    })
  }

  return (
    <>
      {pathname !== '/assistant' && !transitioning ? <Pressable
        accessibilityRole="link"
        accessibilityLabel="Open ENNOVA assistant"
        accessibilityHint="Opens the assistant page"
        disabled={transitioning}
        onPress={openAssistant}
        style={[styles.launcher, { right: spacing.md, bottom: buttonBottom }]}
      >
        <SymbolView
          name={{ ios: 'bubble.left.and.bubble.right.fill', android: 'chat', web: 'chat' }}
          tintColor={colors.surface}
          size={25} style={{ alignItems: 'center', justifyContent: 'center' }} />

      </Pressable> : null}
      {transitioning ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.transitionCircle,
            { right: spacing.md, bottom: buttonBottom, transform: [{ scale: circleScale }] },
          ]}
        />
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  launcher: {
    position: 'absolute',
    zIndex: 21,
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 29,
    backgroundColor: colors.teal,
    borderWidth: 3,
    borderColor: colors.surface,
    shadowColor: colors.navy,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 9,
  },
  transitionCircle: {
    position: 'absolute',
    zIndex: 22,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.teal,
  },
})
