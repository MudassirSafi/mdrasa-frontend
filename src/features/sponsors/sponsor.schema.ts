import { z } from 'zod';
import { PAYMENT_METHODS } from '../finance/transaction.schema';

export const sponsorSchema = z.object({
  name: z.string().min(2, 'validation.sponsorNameMin'),
  phone: z.string().optional(),
  monthlyCommitment: z.coerce.number().positive('validation.commitmentPositive'),
  startDate: z.string().min(1, 'validation.startDateRequired'),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  notes: z.string().optional(),
});

export const recordSponsorPaymentSchema = z.object({
  sponsorId: z.string().min(1, 'validation.sponsorRequired'),
  amount: z.coerce.number().positive('validation.paymentAmountPositive'),
  month: z.string().min(1, 'validation.targetMonthRequired'),
  paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  date: z.string().min(1, 'validation.paymentDateRequired'),
  note: z.string().optional(),
});

export type SponsorFormData = z.infer<typeof sponsorSchema>;
export type RecordSponsorPaymentFormData = z.infer<typeof recordSponsorPaymentSchema>;
