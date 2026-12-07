import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { colors, minimumTouchTarget, spacing } from '@/constants/theme'

export type EntryKind = 'diary' | 'letter'

type EntryTypePickerModalProps = {
  visible: boolean
  onClose: () => void
  onSelect: (kind: EntryKind) => void
}

const entryTypes: {
  kind: EntryKind
  title: string
  description: string
  icon: { ios: 'book' | 'envelope'; android: 'menu_book' | 'mail'; web: 'menu_book' | 'mail' }
}[] = [
  {
    kind: 'diary',
    title: 'Diary Entry',
    description: 'Personal experiences, thoughts, memories, and everyday moments.',
    icon: { ios: 'book', android: 'menu_book', web: 'menu_book' },
  },
  {
    kind: 'letter',
    title: 'Letter of Wishes',
    description: 'Personal messages or instructions intended for chosen beneficiaries in the future.',
    icon: { ios: 'envelope', android: 'mail', web: 'mail' },
  },
]

export function EntryTypePickerModal({ visible, onClose, onSelect }: EntryTypePickerModalProps) {
  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close entry type selection"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <ScrollView
          contentContainerStyle={styles.dialogPosition}
          keyboardShouldPersistTaps="handled"
        >
          <View accessibilityViewIsModal style={styles.dialog}>
            <View style={styles.headingRow}>
              <View style={styles.headingCopy}>
                <Text accessibilityRole="header" style={styles.title}>Write Entry</Text>
                <Text style={styles.subtitle}>Choose the kind of memory you want to create.</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close entry type selection"
                onPress={onClose}
                style={styles.closeButton}
              >
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  tintColor={colors.muted}
                  size={17} style={{ alignItems: 'center', justifyContent: 'center' }} />

              </Pressable>
            </View>

            <View style={styles.options}>
              {entryTypes.map((entryType) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={entryType.title}
                  key={entryType.kind}
                  onPress={() => onSelect(entryType.kind)}
                  style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
                >
                  <View style={styles.iconBadge}>
                    <SymbolView name={entryType.icon} tintColor={colors.teal} size={23} style={{ alignItems: 'center', justifyContent: 'center' }} />
                  </View>
                  <View style={styles.optionCopy}>
                    <Text style={styles.optionTitle}>{entryType.title}</Text>
                    <Text style={styles.optionDescription}>{entryType.description}</Text>
                  </View>
                  <SymbolView
                    name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                    tintColor={colors.muted}
                    size={18} style={{ alignItems: 'center', justifyContent: 'center' }} />

                </Pressable>
              ))}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel entry type selection"
              onPress={onClose}
              style={styles.cancelButton}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: 'rgba(13, 25, 48, 0.58)',
  },
  dialogPosition: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.lg,
  },
  dialog: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.surface,
    shadowColor: colors.navy,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 12,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  headingCopy: {
    flex: 1,
    gap: 5,
  },
  title: {
    color: colors.navy,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  closeButton: {
    width: minimumTouchTarget,
    height: minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -spacing.xs,
    marginRight: -spacing.xs,
    borderRadius: minimumTouchTarget / 2,
    backgroundColor: colors.canvas,
  },
  options: {
    gap: spacing.sm,
  },
  option: {
    minHeight: 94,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    backgroundColor: colors.canvas,
  },
  optionPressed: {
    borderColor: colors.teal,
    backgroundColor: colors.cyan,
    opacity: 0.9,
  },
  iconBadge: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.cyan,
  },
  optionCopy: {
    flex: 1,
    gap: 4,
  },
  optionTitle: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  optionDescription: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  cancelButton: {
    minHeight: minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
})
