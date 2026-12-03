import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radius } from '../theme';
import { useRTL } from '../i18n';

export interface DropdownOption {
  value: string;
  label: string;
  subtitle?: string;
  badge?: string;
  disabled?: boolean;
}

interface SelectDropdownProps {
  label: string;
  value: string;
  options: DropdownOption[];
  onSelect: (value: string) => void;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  placeholder?: string;
  error?: string;
}

export function SelectDropdown({
  label,
  value,
  options,
  onSelect,
  icon,
  placeholder,
  error,
}: SelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const { textAlign, urduTextStyle } = useRTL();

  const selectedOption = options.find((o) => o.value === value);

  return (
    <View style={styles.container}>
      <Text style={[styles.label, { textAlign }, urduTextStyle]}>{label}</Text>
      <TouchableOpacity
        style={[styles.trigger, open && styles.triggerOpen, error ? styles.triggerError : null]}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.8}
      >
        {icon ? (
          <Ionicons
            name={icon}
            size={18}
            color={open ? colors.primary : colors.textSecondary}
          />
        ) : null}
        <Text
          style={[
            styles.triggerText,
            !selectedOption && styles.placeholderText,
            { textAlign },
            urduTextStyle,
          ]}
          numberOfLines={1}
        >
          {selectedOption ? selectedOption.label : placeholder || ''}
        </Text>
        <Ionicons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={open ? colors.primary : colors.textMuted}
        />
      </TouchableOpacity>

      {open && (
        <ScrollView style={styles.menu} nestedScrollEnabled>
          {options.map((opt, idx) => {
            const selected = opt.value === value;
            const isDisabled = Boolean(opt.disabled);
            return (
              <TouchableOpacity
                key={opt.value}
                style={[
                  styles.menuItem,
                  idx > 0 && styles.menuItemBorder,
                  selected && styles.menuItemActive,
                  isDisabled && styles.menuItemDisabled,
                ]}
                onPress={() => {
                  if (isDisabled) return;
                  onSelect(opt.value);
                  setOpen(false);
                }}
                disabled={isDisabled}
                activeOpacity={0.75}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.menuItemText,
                      selected && styles.menuItemTextActive,
                      isDisabled && styles.menuItemTextDisabled,
                      { textAlign },
                      urduTextStyle,
                    ]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                  {opt.subtitle ? (
                    <Text
                      style={[styles.menuItemSubtitle, { textAlign }, urduTextStyle]}
                      numberOfLines={1}
                    >
                      {opt.subtitle}
                    </Text>
                  ) : null}
                </View>
                {opt.badge ? (
                  <View
                    style={[
                      styles.badgePill,
                      isDisabled ? styles.badgePillMuted : styles.badgePillPrimary,
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgePillText,
                        isDisabled ? styles.badgePillTextMuted : styles.badgePillTextPrimary,
                      ]}
                    >
                      {opt.badge}
                    </Text>
                  </View>
                ) : null}
                {selected && !isDisabled && (
                  <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {error ? <Text style={[styles.errorText, { textAlign }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.md,
  },
  label: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  triggerOpen: {
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  triggerError: {
    borderColor: colors.error,
  },
  triggerText: {
    flex: 1,
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.medium,
    color: colors.text,
  },
  placeholderText: {
    color: colors.textMuted,
  },
  menu: {
    marginTop: 6,
    maxHeight: 240,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    gap: spacing.sm,
  },
  menuItemBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  menuItemActive: {
    backgroundColor: colors.primaryLight,
  },
  menuItemDisabled: {
    backgroundColor: colors.surfaceSubtle,
    opacity: 0.62,
  },
  menuItemText: {
    fontSize: typography.sizes.sm + 1,
    color: colors.text,
  },
  menuItemTextActive: {
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  menuItemTextDisabled: {
    color: colors.textMuted,
  },
  menuItemSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 1,
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  badgePillPrimary: {
    backgroundColor: colors.primaryLight,
  },
  badgePillMuted: {
    backgroundColor: colors.border,
  },
  badgePillText: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
  },
  badgePillTextPrimary: {
    color: colors.primaryDark,
  },
  badgePillTextMuted: {
    color: colors.textSecondary,
  },
  errorText: {
    fontSize: typography.sizes.xs,
    color: colors.error,
    marginTop: 4,
  },
});
