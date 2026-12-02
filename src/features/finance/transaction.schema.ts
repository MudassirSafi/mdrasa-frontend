import { z } from 'zod';

export const INCOME_CATEGORIES = [
  'General Donation',
  'Zakat',
  'Sadaqah',
  'Student Fees',
  'Sponsor Payment',
  'Qarza / Loan',
  'Other',
] as const;

export const EXPENSE_CATEGORIES = [
  'Teacher Salary',
  'Utilities & Bills',
  'Maintenance & Repairs',
  'Food & Ration',
  'Books & Supplies',
  'Previous Qarza / Debt',
  'Qarza Repayment',
  'Other',
] as const;

export const PAYMENT_METHODS = [
  'CASH',
  'BANK_TRANSFER',
  'EASYPAISA_JAZZCASH',
  'CHEQUE',
] as const;

export const incomeSchema = z.object({
  amount: z.coerce.number().positive('validation.amountPositive'),
  category: z.string().min(1, 'validation.categoryRequired'),
  receivedFrom: z.string().optional(),
  sponsorId: z.string().optional(),
  date: z.string().min(1, 'validation.dateRequired'),
  paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  note: z.string().optional(),
});

export const expenseSchema = z.object({
  amount: z.coerce.number().positive('validation.amountPositive'),
  category: z.string().min(1, 'validation.categoryRequired'),
  teacherId: z.string().optional(),
  salaryMonth: z.string().optional(),
  paidTo: z.string().min(1, 'validation.paidToRequired'),
  date: z.string().min(1, 'validation.dateRequired'),
  paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  note: z.string().optional(),
});

export const teacherSalaryPayoutSchema = z.object({
  teacherId: z.string().min(1, 'validation.teacherRequired'),
  salaryMonth: z.string().min(1, 'validation.salaryMonthRequired'),
  amount: z.coerce.number().positive('validation.salaryAmountPositive'),
  date: z.string().min(1, 'validation.paymentDateRequired'),
  paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  note: z.string().optional(),
});

export type IncomeFormData = z.infer<typeof incomeSchema>;
export type ExpenseFormData = z.infer<typeof expenseSchema>;
export type TeacherSalaryPayoutFormData = z.infer<typeof teacherSalaryPayoutSchema>;
