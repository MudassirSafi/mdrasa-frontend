import { z } from 'zod';

export const teacherSchema = z.object({
  name: z.string().min(2, 'validation.nameMin'),
  phone: z.string().optional(),
  role: z.string().min(1, 'validation.roleRequired'),
  subject: z.string().optional(),
  salary: z.coerce.number().min(0, 'validation.salaryMin').default(0),
  joiningDate: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  notes: z.string().optional(),
});

export type TeacherFormData = z.infer<typeof teacherSchema>;
