import { z } from 'zod';

export const studentSchema = z.object({
  fullName: z.string().min(2, 'validation.nameMin'),
  guardianName: z.string().optional(),
  phone: z.string().optional(),
  dob: z.string().optional(),
  program: z.string().min(1, 'validation.programRequired'),
  admissionDate: z.string().min(1, 'validation.admissionDateRequired'),
  status: z.enum(['ACTIVE', 'ARCHIVED']).default('ACTIVE'),
  address: z.string().optional(),
  notes: z.string().optional(),
});

export type StudentFormData = z.infer<typeof studentSchema>;
