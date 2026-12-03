import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  AccessibilityInfo,
  Platform,
  Dimensions,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Polygon, Path, G } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

const TEAL_BG = '#013E45';
const TURQUOISE = '#25B8B0';
const WARM_IVORY = '#FBF7EE';
const SOFT_IVORY = '#D9E9E8';

const LOGO_ASSET = require('../../assets/medvonizam-welcome.png');

interface WelcomeSplashProps {
  onComplete: () => void;
}

/**
 * First-launch Islamic welcome experience for MedvoNizam.
 * - Deep teal (#013E45) + turquoise (#25B8B0) mosque-inspired geometric SVG pattern
 * - Warm ivory Arabic Bismillah, Urdu خوش آمدید, and MedvoNizam brand lockup
 * - ~3.0s UI-thread Reanimated sequence; respects Reduced Motion accessibility preference
 */
export function WelcomeSplash({ onComplete }: WelcomeSplashProps) {
  const [reduceMotion, setReduceMotion] = useState(false);

  const bgOpacity = useSharedValue(0);
  const patternOpacity = useSharedValue(0);
  const patternRotate = useSharedValue(0);
  const bismillahOpacity = useSharedValue(0);
  const bismillahY = useSharedValue(16);
  const urduOpacity = useSharedValue(0);
  const urduY = useSharedValue(12);
  const brandOpacity = useSharedValue(0);
  const brandScale = useSharedValue(0.94);
  const exitOpacity = useSharedValue(1);

  useEffect(() => {
    let mounted = true;
    let finishTimer: ReturnType<typeof setTimeout> | null = null;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!mounted) return;
        setReduceMotion(enabled);

        if (enabled) {
          bgOpacity.value = 1;
          patternOpacity.value = 0.22;
          bismillahOpacity.value = 1;
          bismillahY.value = 0;
          urduOpacity.value = 1;
          urduY.value = 0;
          brandOpacity.value = 1;
          brandScale.value = 1;
          finishTimer = setTimeout(() => {
            if (mounted) onComplete();
          }, 1400);
          return;
        }

        const easeOut = Easing.out(Easing.cubic);

        // 1. Background fade-in (0ms -> 350ms)
        bgOpacity.value = withTiming(1, { duration: 350, easing: easeOut });

        // 2. Subtle Islamic geometric pattern fade & gentle slow rotation (150ms -> 2900ms)
        patternOpacity.value = withDelay(150, withTiming(0.22, { duration: 900, easing: easeOut }));
        patternRotate.value = withDelay(
          150,
          withTiming(18, { duration: 2800, easing: Easing.inOut(Easing.quad) })
        );

        // 3. Bismillah gentle opacity + upward float (300ms -> 1050ms)
        bismillahOpacity.value = withDelay(300, withTiming(1, { duration: 750, easing: easeOut }));
        bismillahY.value = withDelay(300, withTiming(0, { duration: 750, easing: easeOut }));

        // 4. Urdu خوش آمدید appears (950ms -> 1600ms)
        urduOpacity.value = withDelay(950, withTiming(1, { duration: 650, easing: easeOut }));
        urduY.value = withDelay(950, withTiming(0, { duration: 650, easing: easeOut }));

        // 5. MedvoNizam logo + brand fades in (1450ms -> 2250ms)
        brandOpacity.value = withDelay(1450, withTiming(1, { duration: 750, easing: easeOut }));
        brandScale.value = withDelay(1450, withTiming(1, { duration: 750, easing: easeOut }));

        // 6. Gentle exit fade at 2750ms -> complete at ~3100ms
        exitOpacity.value = withDelay(2750, withTiming(0, { duration: 350, easing: easeOut }));

        finishTimer = setTimeout(() => {
          if (mounted) onComplete();
        }, 3120);
      })
      .catch(() => {
        finishTimer = setTimeout(() => {
          if (mounted) onComplete();
        }, 2800);
      });

    return () => {
      mounted = false;
      if (finishTimer) clearTimeout(finishTimer);
    };
  }, [
    bgOpacity,
    patternOpacity,
    patternRotate,
    bismillahOpacity,
    bismillahY,
    urduOpacity,
    urduY,
    brandOpacity,
    brandScale,
    exitOpacity,
    onComplete,
  ]);

  const rootStyle = useAnimatedStyle(() => ({
    opacity: bgOpacity.value * exitOpacity.value,
  }));

  const patternStyle = useAnimatedStyle(() => ({
    opacity: patternOpacity.value,
    transform: [{ rotate: `${patternRotate.value}deg` }],
  }));

  const bismillahStyle = useAnimatedStyle(() => ({
    opacity: bismillahOpacity.value,
    transform: [{ translateY: bismillahY.value }],
  }));

  const urduStyle = useAnimatedStyle(() => ({
    opacity: urduOpacity.value,
    transform: [{ translateY: urduY.value }],
  }));

  const brandStyle = useAnimatedStyle(() => ({
    opacity: brandOpacity.value,
    transform: [{ scale: brandScale.value }],
  }));

  const patternSize = Math.min(SCREEN_W, SCREEN_H) * 0.92;

  return (
    <Animated.View
      style={[styles.container, rootStyle]}
      accessible
      accessibilityLabel="MedvoNizam Masjid and Madrasa Management System"
    >
      <StatusBar style="light" />

      {/* Subtle Mosque-Inspired Islamic Geometric Pattern */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.patternLayer,
          { width: patternSize, height: patternSize },
          patternStyle,
        ]}
      >
        <Svg width={patternSize} height={patternSize} viewBox="0 0 240 240">
          <G stroke={TURQUOISE} fill="none">
            <Circle cx="120" cy="120" r="108" strokeWidth="0.9" strokeDasharray="4 6" />
            <Circle cx="120" cy="120" r="88" strokeWidth="1" />
            <Circle cx="120" cy="120" r="64" strokeWidth="0.8" />
            {/* 8-Pointed Rub el Hizb Islamic Star */}
            <Polygon
              points="120,24 148,92 216,120 148,148 120,216 92,148 24,120 92,92"
              strokeWidth="1.1"
            />
            <Polygon
              points="52,52 120,76 188,52 164,120 188,188 120,164 52,188 76,120"
              strokeWidth="0.9"
            />
            {/* Minimal Mosque Arch Crest */}
            <Path
              d="M 86 150 Q 120 84 154 150"
              strokeWidth="0.9"
              strokeOpacity="0.65"
            />
          </G>
        </Svg>
      </Animated.View>

      {/* Main Content Stack */}
      <View style={styles.content}>
        {/* Exact Arabic Bismillah (proper RTL) */}
        <Animated.View style={[styles.bismillahWrap, bismillahStyle]}>
          <Text
            style={styles.bismillahText}
            allowFontScaling={!reduceMotion}
            accessibilityRole="header"
          >
            {'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ'}
          </Text>
          <View style={styles.ornamentLine}>
            <View style={styles.lineSeg} />
            <View style={styles.diamond} />
            <View style={styles.lineSeg} />
          </View>
        </Animated.View>

        {/* Urdu Welcome */}
        <Animated.View style={[styles.urduWrap, urduStyle]}>
          <Text style={styles.urduWelcome}>{'خوش آمدید'}</Text>
        </Animated.View>

        {/* MedvoNizam Brand Lockup */}
        <Animated.View style={[styles.brandWrap, brandStyle]}>
          <View style={styles.logoFrame}>
            <Image source={LOGO_ASSET} style={styles.logoImg} resizeMode="contain" />
          </View>
          <Text style={styles.brandTitle}>MedvoNizam</Text>
          <Text style={styles.brandSubtitle}>Masjid &amp; Madrasa Management System</Text>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: TEAL_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  patternLayer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    width: '100%',
  },
  bismillahWrap: {
    alignItems: 'center',
    marginBottom: 18,
  },
  bismillahText: {
    fontSize: Platform.OS === 'ios' ? 28 : 26,
    color: WARM_IVORY,
    textAlign: 'center',
    writingDirection: 'rtl',
    lineHeight: 46,
    fontWeight: '600',
    letterSpacing: 0,
  },
  ornamentLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  lineSeg: {
    width: 48,
    height: 1,
    backgroundColor: TURQUOISE,
    opacity: 0.55,
  },
  diamond: {
    width: 7,
    height: 7,
    backgroundColor: TURQUOISE,
    transform: [{ rotate: '45deg' }],
    opacity: 0.85,
  },
  urduWrap: {
    marginBottom: 34,
  },
  urduWelcome: {
    fontSize: 22,
    color: TURQUOISE,
    textAlign: 'center',
    writingDirection: 'rtl',
    lineHeight: 38,
    fontWeight: '600',
  },
  brandWrap: {
    alignItems: 'center',
  },
  logoFrame: {
    width: 108,
    height: 108,
    borderRadius: 28,
    backgroundColor: 'rgba(37, 184, 176, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(37, 184, 176, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    marginBottom: 16,
  },
  logoImg: {
    width: '100%',
    height: '100%',
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: WARM_IVORY,
    letterSpacing: 0.8,
  },
  brandSubtitle: {
    fontSize: 13,
    color: SOFT_IVORY,
    marginTop: 6,
    letterSpacing: 0.3,
    textAlign: 'center',
  },
});
