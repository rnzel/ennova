import { useEffect, useRef, useState } from 'react'
import { router, usePathname } from 'expo-router'
import { Pressable, StyleSheet, Text } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { colors, minimumTouchTarget } from '@/constants/theme'
import { EntryTypePickerModal, type EntryKind } from '@/components/EntryTypePickerModal'

type WriteEntryButtonProps = {
  variant: 'home' | 'journal' | 'floating'
}

export function WriteEntryButton({ variant }: WriteEntryButtonProps) {
  const [pickerVisible, setPickerVisible] = useState(false)
  const navigationLocked = useRef(false)
  const pathname = usePathname()

  useEffect(() => {
    if (pathname !== '/entries/new') navigationLocked.current = false
  }, [pathname])

  const openPicker = () => {
    if (navigationLocked.current) return
    setPickerVisible(true)
  }

  const selectEntryType = (kind: EntryKind) => {
    if (navigationLocked.current) return
    navigationLocked.current = true
    setPickerVisible(false)
    router.push(kind === 'letter' ? '/entries/letter' : '/entries/diary')
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={variant === 'floating' ? 'Add entry' : 'Write Entry'}
        onPress={openPicker}
        style={({ pressed }) => [
          variant === 'home' ? styles.homeButton : variant === 'floating' ? styles.floatingButton : styles.journalButton,
          pressed && styles.pressed,
        ]}
      >
        {variant === 'floating' ? (
          <SymbolView
            name={{ ios: 'plus', android: 'add', web: 'add' }}
            tintColor={colors.surface}
            size={28} style={{ alignItems: 'center', justifyContent: 'center' }} />

        ) : variant === 'home' ? (
          <SymbolView
            name={{ ios: 'square.and.pencil', android: 'edit_note', web: 'edit_note' }}
            tintColor={colors.teal}
            size={27} style={{ alignItems: 'center', justifyContent: 'center' }} />

        ) : null}
        {variant !== 'floating' ? (
          <Text style={variant === 'home' ? styles.homeLabel : styles.journalLabel}>Write Entry</Text>
        ) : null}
      </Pressable>
      <EntryTypePickerModal
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        onSelect={selectEntryType}
      />
    </>
  )
}

const styles = StyleSheet.create({
  homeButton: {
    width: '39%',
    minWidth: 105,
    minHeight: minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.teal,
    backgroundColor: 'transparent',
  },
  journalButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.teal,
  },
  floatingButton: {
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 29,
    backgroundColor: colors.teal,
    elevation: 6,
    shadowColor: colors.navy,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.24,
    shadowRadius: 5,
  },
  homeLabel: {
    flexShrink: 1,
    color: colors.teal,
    fontSize: 11,
    fontWeight: '700',
  },
  journalLabel: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.82,
  },
})
