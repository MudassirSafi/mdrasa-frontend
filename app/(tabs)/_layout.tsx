import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, radius, shadows, spacing } from '../../src/theme';

type TabIconName = React.ComponentProps<typeof Ionicons>['name'];

interface TabMeta {
  activeIcon: TabIconName;
  inactiveIcon: TabIconName;
  labelKey: string;
}

const TAB_CONFIG: Record<string, TabMeta> = {
  index: {
    activeIcon: 'grid',
    inactiveIcon: 'grid-outline',
    labelKey: 'nav.dashboard',
  },
  students: {
    activeIcon: 'people',
    inactiveIcon: 'people-outline',
    labelKey: 'nav.students',
  },
  teachers: {
    activeIcon: 'school',
    inactiveIcon: 'school-outline',
    labelKey: 'nav.teachers',
  },
  finance: {
    activeIcon: 'wallet',
    inactiveIcon: 'wallet-outline',
    labelKey: 'nav.finance',
  },
  settings: {
    activeIcon: 'settings',
    inactiveIcon: 'settings-outline',
    labelKey: 'nav.settings',
  },
};

function AnimatedTabButton({
  routeName,
  label,
  isFocused,
  onPress,
  onLongPress,
}: {
  routeName: string;
  label: string;
  isFocused: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const scaleAnim = useRef(new Animated.Value(isFocused ? 1.06 : 1)).current;
  const liftAnim = useRef(new Animated.Value(isFocused ? -3 : 0)).current;
  const pillAnim = useRef(new Animated.Value(isFocused ? 1 : 0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: isFocused ? 1.06 : 1,
        useNativeDriver: true,
        speed: 22,
        bounciness: 10,
      }),
      Animated.spring(liftAnim, {
        toValue: isFocused ? -3 : 0,
        useNativeDriver: true,
        speed: 22,
        bounciness: 10,
      }),
      Animated.timing(pillAnim, {
        toValue: isFocused ? 1 : 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }, [isFocused, scaleAnim, liftAnim, pillAnim]);

  const handlePressIn = () => {
    Animated.spring(scaleAnim, {
      toValue: 0.9,
      useNativeDriver: true,
      speed: 35,
      bounciness: 4,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scaleAnim, {
      toValue: isFocused ? 1.06 : 1,
      useNativeDriver: true,
      speed: 22,
      bounciness: 10,
    }).start();
  };

  const meta = TAB_CONFIG[routeName] || TAB_CONFIG.index;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={isFocused ? { selected: true } : {}}
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={styles.tabItem}
    >
      <Animated.View
        style={[
          styles.tabInner,
          {
            transform: [{ translateY: liftAnim }, { scale: scaleAnim }],
          },
        ]}
      >
        <View style={[styles.iconPill, isFocused && styles.iconPillActive]}>
          <Ionicons
            name={isFocused ? meta.activeIcon : meta.inactiveIcon}
            size={22}
            color={isFocused ? colors.primary : colors.textMuted}
          />
        </View>
        <Text
          style={[
            styles.tabLabel,
            isFocused ? styles.tabLabelActive : styles.tabLabelInactive,
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function CustomAnimatedTabBar({ state, descriptors, navigation }: any) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();

  // Always respect Android gesture/3-button bar & iOS home indicator so tabs are 100% visible
  const bottomPadding = Math.max(insets.bottom, 12);
  const routes: Array<{ key: string; name: string }> = state?.routes ?? [];

  return (
    <View style={[styles.tabBarOuter, { paddingBottom: bottomPadding }]}>
      <View style={[styles.tabBarContainer, shadows.lg]}>
        {routes.map((route, index) => {
          const options = descriptors?.[route.key]?.options ?? {};
          const isFocused = state?.index === index;
          const meta = TAB_CONFIG[route.name];
          const label =
            typeof options.title === 'string'
              ? options.title
              : meta
              ? t(meta.labelKey)
              : route.name;

          const onPress = () => {
            const event = navigation?.emit?.({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event?.defaultPrevented) {
              if (typeof navigation?.navigate === 'function') {
                navigation.navigate(route.name);
              } else {
                const href = route.name === 'index' ? '/(tabs)' : `/(tabs)/${route.name}`;
                router.navigate(href as never);
              }
            }
          };

          const onLongPress = () => {
            navigation?.emit?.({
              type: 'tabLongPress',
              target: route.key,
            });
          };

          return (
            <AnimatedTabButton
              key={route.key}
              routeName={route.name}
              label={label}
              isFocused={isFocused}
              onPress={onPress}
              onLongPress={onLongPress}
            />
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { t } = useTranslation();

  return (
    <Tabs
      tabBar={(props) => <CustomAnimatedTabBar {...props} />}
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.primary,
        },
        headerTintColor: colors.textInverse,
        headerTitleStyle: {
          fontWeight: '700',
          fontSize: 18,
        },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('nav.dashboard') }} />
      <Tabs.Screen name="students" options={{ title: t('nav.students') }} />
      <Tabs.Screen name="teachers" options={{ title: t('nav.teachers') }} />
      <Tabs.Screen name="finance" options={{ title: t('nav.finance') }} />
      <Tabs.Screen name="settings" options={{ title: t('nav.settings') }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBarOuter: {
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  tabBarContainer: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },
  tabInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPill: {
    width: 44,
    height: 32,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  iconPillActive: {
    backgroundColor: colors.primaryLight,
  },
  tabLabel: {
    fontSize: 11,
    textAlign: 'center',
  },
  tabLabelActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  tabLabelInactive: {
    color: colors.textMuted,
    fontWeight: '500',
  },
});
