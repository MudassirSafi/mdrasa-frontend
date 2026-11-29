import { z } from 'zod';

export const signInSchema = z.object({
  email: z.string().trim().email('validation.emailInvalid'),
  password: z.string().min(6, 'validation.passwordMin'),
});

export const signUpSchema = z
  .object({
    name: z.string().trim().min(2, 'validation.nameMin'),
    madrasaName: z.string().trim().min(2, 'validation.madrasaNameMin'),
    email: z.string().trim().email('validation.emailInvalid'),
    password: z.string().min(6, 'validation.passwordMin'),
    confirmPassword: z.string().min(6, 'validation.passwordMin'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'validation.passwordMismatch',
    path: ['confirmPassword'],
  });

export type SignInFormData = z.infer<typeof signInSchema>;
export type SignUpFormData = z.infer<typeof signUpSchema>;

/**
 * Evaluates password strength for visual feedback during sign-up.
 */
export function getPasswordStrength(password: string): 'weak' | 'medium' | 'strong' {
  if (password.length < 6) return 'weak';
  let score = 0;
  if (password.length >= 8) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  if (score >= 3) return 'strong';
  if (score >= 1) return 'medium';
  return 'weak';
}

/**
 * Maps Firebase Auth error codes to clean, localized i18n keys.
 */
export function mapFirebaseAuthError(error: unknown, fallbackKey: string): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: string }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'auth.errors.invalidCredential';
    case 'auth/email-already-in-use':
      return 'auth.errors.emailInUse';
    case 'auth/weak-password':
      return 'auth.errors.weakPassword';
    case 'auth/too-many-requests':
      return 'auth.errors.tooManyRequests';
    case 'auth/network-request-failed':
      return 'auth.errors.network';
    case 'auth/operation-not-allowed':
      return 'auth.errors.operationNotAllowed';
    case 'auth/user-disabled':
      return 'auth.errors.userDisabled';
    default:
      return fallbackKey;
  }
}
