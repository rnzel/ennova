// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: n/a (interface navigation)

import { router, Tabs } from 'expo-router'
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs'
import { SymbolView } from 'expo-symbols'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '@/constants/theme'

const iconNames = {
  index: { ios: 'house.fill', android: 'home', web: 'home' },
  journal: { ios: 'book.closed.fill', android: 'menu_book', web: 'menu_book' },
  people: { ios: 'person.2.fill', android: 'people', web: 'people' },
  policy: { ios: 'lock.shield.fill', android: 'policy', web: 'policy' },
} as const

const tabPaths = {
  index: '/(tabs)',
  journal: '/(tabs)/journal',
  people: '/(tabs)/people',
  policy: '/(tabs)/policy',
} as const

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <CenteredTabBar {...props} />}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="journal" options={{ title: 'Journal' }} />
      <Tabs.Screen name="people" options={{ title: 'People' }} />
      <Tabs.Screen name="policy" options={{ title: 'Policy' }} />
    </Tabs>
  )
}

function CenteredTabBar({ state, descriptors }: BottomTabBarProps) {
  const insets = useSafeAreaInsets()
  const leftRoutes = state.routes.slice(0, 2)
  const rightRoutes = state.routes.slice(2, 4)

  const renderTab = (route: typeof state.routes[number]) => {
    const index = state.routes.indexOf(route)
    const focused = state.index === index
    const options = descriptors[route.key].options
    const color = focused ? colors.teal : colors.muted
    const title = options.title ?? route.name
    const icon = iconNames[route.name as keyof typeof iconNames]

    return (
      <Pressable
        key={route.key}
        accessibilityRole="button"
        accessibilityLabel={options.tabBarAccessibilityLabel ?? title}
        accessibilityState={{ selected: focused }}
        onPress={() => {
          const path = tabPaths[route.name as keyof typeof tabPaths]
          if (path) router.navigate(path)
        }}
        style={styles.tabButton}
      >
        {icon ? <SymbolView name={icon} tintColor={color} size={21} style={{ alignItems: 'center', justifyContent: 'center' }} /> : null}
        <Text numberOfLines={1} style={[styles.tabLabel, { color }]}>{title}</Text>
      </Pressable>
    )
  }

  return (
    <View style={[styles.navigationRow, { bottom: insets.bottom + 12 }]}>
      {leftRoutes.map(renderTab)}
      <View style={styles.assistantSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open ENNOVA assistant"
          onPress={() => router.navigate('/assistant')}
          style={styles.assistantButton}
        >
          <SymbolView
            name={{ ios: 'bubble.left.and.bubble.right.fill', android: 'chat', web: 'chat' }}
            tintColor={colors.surface}
            size={23} style={{ alignItems: 'center', justifyContent: 'center' }} />

        </Pressable>
      </View>
      {rightRoutes.map(renderTab)}
    </View>
  )
}

const styles = StyleSheet.create({
  navigationRow: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    height: 62,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  tabButton: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 2,
  },
  tabLabel: {
    fontSize: 9,
    fontWeight: '600',
  },
  assistantSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assistantButton: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 23,
    backgroundColor: colors.teal,
  },
})
