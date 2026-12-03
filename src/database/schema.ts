export type SyncStatus = 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED';
export type UserRole = 'Admin' | 'Staff' | 'Viewer';
export type AppLanguage = 'en' | 'ur';
export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LEAVE';
export type AttendanceSession = 'MORNING' | 'DAY' | 'NIGHT';
export type QarzaStatus = 'OPEN' | 'PARTIAL' | 'SETTLED';

export interface MadrasaModel {
  id: string;
  name: string;
  address?: string;
  phone?: string;
  currency: string;
  attendanceSessions?: string; // e.g. 'MORNING,DAY,NIGHT'
  version?: number;
  deletedAt?: string | null;
  updatedBy?: string;
  syncStatus?: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface UserModel {
  id: string;
  madrasaId: string;
  email: string;
  name: string;
  role: UserRole;
  language?: AppLanguage;
  createdAt: string;
  updatedAt: string;
}

export interface StudentModel {
  id: string;
  madrasaId: string;
  fullName: string;
  guardianName?: string;
  phone?: string;
  dob?: string;
  program?: string;
  admissionDate: string;
  status: 'ACTIVE' | 'ARCHIVED';
  address?: string;
  notes?: string;
  version?: number;
  deletedAt?: string | null;
  updatedBy?: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherModel {
  id: string;
  madrasaId: string;
  name: string;
  phone?: string;
  role?: string;
  subject?: string;
  salary?: number;
  joiningDate?: string;
  status: 'ACTIVE' | 'INACTIVE';
  notes?: string;
  version?: number;
  deletedAt?: string | null;
  updatedBy?: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SponsorModel {
  id: string;
  madrasaId: string;
  name: string;
  phone?: string;
  monthlyCommitment: number;
  startDate: string;
  status: 'ACTIVE' | 'INACTIVE';
  notes?: string;
  version?: number;
  deletedAt?: string | null;
  updatedBy?: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface IncomeModel {
  id: string;
  madrasaId: string;
  amount: number;
  category: string;
  sponsorId?: string;
  studentId?: string;
  receivedFrom?: string;
  date: string;
  paymentMethod?: string;
  note?: string;
  createdBy: string;
  adjustmentOfId?: string | null;
  isReversal?: number;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseModel {
  id: string;
  madrasaId: string;
  amount: number;
  category: string;
  teacherId?: string;
  salaryMonth?: string;
  paidTo?: string;
  date: string;
  paymentMethod?: string;
  note?: string;
  createdBy: string;
  adjustmentOfId?: string | null;
  isReversal?: number;
  version?: number;
  deletedAt?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialSummaryModel {
  id: string;
  madrasaId: string;
  month: number;
  year: number;
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  closingBalance: number;
  calculatedAt: string;
}

export type SyncEntityType =
  | 'students'
  | 'teachers'
  | 'sponsors'
  | 'income'
  | 'expenses'
  | 'madrasa'
  | 'audit_events'
  | 'student_attendance'
  | 'teacher_attendance'
  | 'student_fees'
  | 'qarza'
  | 'qarza_repayments';

export interface TeacherAttendanceModel {
  id: string;
  madrasaId: string;
  teacherId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  note?: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StudentFeeModel {
  id: string;
  madrasaId: string;
  studentId: string;
  year: number;
  month: number; // 1..12
  amount: number;
  paidDate: string; // YYYY-MM-DD
  paymentMethod?: 'CASH' | 'BANK_TRANSFER' | 'EASYPAISA_JAZZCASH' | 'CHEQUE';
  incomeId?: string;
  isEdited?: number; // 0 or 1
  originalAmount?: number | null;
  editedAt?: string | null;
  editReason?: string | null;
  note?: string;
  version?: number;
  deletedAt?: string | null;
  updatedBy?: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface QarzaModel {
  id: string;
  madrasaId: string;
  lenderName: string;
  lenderPhone?: string;
  amount: number;
  paidAmount: number;
  purpose: string;
  date: string; // YYYY-MM-DD
  dueDate?: string;
  status: QarzaStatus;
  note?: string;
  version?: number;
  deletedAt?: string | null;
  updatedBy?: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface QarzaRepaymentModel {
  id: string;
  madrasaId: string;
  qarzaId: string;
  amount: number;
  date: string; // YYYY-MM-DD
  paymentMethod?: 'CASH' | 'BANK_TRANSFER' | 'EASYPAISA_JAZZCASH' | 'CHEQUE';
  note?: string;
  createdBy: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StudentAttendanceModel {
  id: string;
  madrasaId: string;
  studentId: string;
  date: string; // YYYY-MM-DD
  session: AttendanceSession;
  status: AttendanceStatus;
  note?: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SyncQueueModel {
  queueId: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  payload: string; // JSON serialized payload
  status: SyncStatus;
  attemptCount: number;
  createdAt: string;
  lastAttemptAt?: string | null;
  nextRetryAt?: string | null;
  lastError?: string | null;
}

export interface SyncMetadataModel {
  key: string;
  value: string;
  updatedAt: string;
}

export interface ConflictLogModel {
  id: string;
  madrasaId: string;
  entityType: SyncEntityType;
  entityId: string;
  localPayload: string;
  remotePayload: string;
  resolution?: 'KEEP_LOCAL' | 'KEEP_REMOTE' | 'MERGED' | null;
  resolvedAt?: string | null;
  createdAt: string;
}

export interface AuditEventModel {
  id: string;
  madrasaId: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: string;
  syncStatus: SyncStatus;
  createdAt: string;
}
