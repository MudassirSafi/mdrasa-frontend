import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radius } from '../theme';
import { useRTL } from '../i18n';

export interface DropdownOption {
  value: string;
  label: string;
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
        <View style={styles.menu}>
          {options.map((opt, idx) => {
            const selected = opt.value === value;
            return (
              <TouchableOpacity
                key={opt.value}
                style={[
                  styles.menuItem,
                  idx > 0 && styles.menuItemBorder,
                  selected && styles.menuItemActive,
                ]}
                onPress={() => {
                  onSelect(opt.value);
                  setOpen(false);
                }}
                activeOpacity={0.75}
              >
                <Text
                  style={[
                    styles.menuItemText,
                    selected && styles.menuItemTextActive,
                    { textAlign },
                    urduTextStyle,
                  ]}
                  numberOfLines={1}
                >
                  {opt.label}
                </Text>
                {selected && (
                  <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
                )}
              </TouchableOpacity>
            );
          })}
        </View>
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
  menuItemText: {
    flex: 1,
    fontSize: typography.sizes.sm + 1,
    color: colors.text,
  },
  menuItemTextActive: {
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  errorText: {
    fontSize: typography.sizes.xs,
    color: colors.error,
    marginTop: 4,
  },
});
