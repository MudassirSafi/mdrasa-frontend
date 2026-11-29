import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography } from '../src/theme';
import { Card } from '../src/components';
import { useRTL } from '../src/i18n';

export default function PrivacyPolicyScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { backIcon, textAlign, urduTextStyle } = useRTL();

  const sections = [
    { title: t('settings.privacy.s1Title'), body: t('settings.privacy.s1Body') },
    { title: t('settings.privacy.s2Title'), body: t('settings.privacy.s2Body') },
    { title: t('settings.privacy.s3Title'), body: t('settings.privacy.s3Body') },
    { title: t('settings.privacy.s4Title'), body: t('settings.privacy.s4Body') },
    { title: t('settings.privacy.s5Title'), body: t('settings.privacy.s5Body') },
  ];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name={backIcon} size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { textAlign }, urduTextStyle]}>
          {t('settings.privacyPolicy')}
        </Text>
      </View>

      <Card style={styles.policyCard} elevation="sm">
        {sections.map((sec, i) => (
          <View key={i}>
            <Text style={[styles.sectionTitle, { textAlign }, urduTextStyle]}>{sec.title}</Text>
            <Text style={[styles.bodyText, { textAlign }, urduTextStyle]}>{sec.body}</Text>
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: spacing.xxxl,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  backBtn: {
    padding: spacing.xs,
    marginEnd: spacing.sm,
  },
  screenTitle: {
    flex: 1,
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.primary,
  },
  policyCard: {
    marginHorizontal: spacing.lg,
    padding: spacing.xl,
  },
  sectionTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  bodyText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    lineHeight: 24,
  },
});
