import React from 'react';
import {
  View,
  Text,
  TextInput,
  TextInputProps,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { colors, radius, spacing, typography } from '../theme';
import { useRTL } from '../i18n';

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  containerStyle?: StyleProp<ViewStyle>;
  forceLTR?: boolean;
}

export function Input({
  label,
  error,
  containerStyle,
  style,
  forceLTR,
  keyboardType,
  ...rest
}: InputProps) {
  const { isRTL, textAlign, urduTextStyle } = useRTL();
  const shouldUseLTR =
    forceLTR ||
    keyboardType === 'email-address' ||
    keyboardType === 'phone-pad' ||
    keyboardType === 'numeric' ||
    keyboardType === 'decimal-pad';

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? (
        <Text style={[styles.label, { textAlign }, urduTextStyle]}>{label}</Text>
      ) : null}
      <TextInput
        style={[
          styles.input,
          { textAlign: shouldUseLTR ? 'left' : textAlign },
          shouldUseLTR ? styles.ltrInput : isRTL ? styles.rtlInput : null,
          error ? styles.inputError : null,
          style,
        ]}
        keyboardType={keyboardType}
        placeholderTextColor={colors.textMuted}
        {...rest}
      />
      {error ? (
        <Text style={[styles.errorText, { textAlign }, urduTextStyle]}>{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.md,
  },
  label: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.medium,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  input: {
    minHeight: 48,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.sizes.md,
    color: colors.text,
  },
  inputError: {
    borderColor: colors.error,
  },
  rtlInput: {
    writingDirection: 'rtl',
  },
  ltrInput: {
    writingDirection: 'ltr',
  },
  errorText: {
    fontSize: typography.sizes.xs,
    color: colors.error,
    marginTop: spacing.xs,
  },
});
