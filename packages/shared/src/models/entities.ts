export type TransactionType = 'income' | 'expense' | 'transfer';
export type CategoryType = 'income' | 'expense';
export type ThemeMode = 'light' | 'dark' | 'system';
export type FontPresetId =
  | 'jakarta'
  | 'inter'
  | 'manrope'
  | 'poppins'
  | 'dm-sans'
  | 'space-grotesk'
  | 'system';
export type FontScale = 'compact' | 'default' | 'comfortable' | 'large';
export type CurrencyPosition = 'prefix' | 'suffix';
export type PeriodGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom' | 'all';
export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type CaptureSource = 'notification' | 'receipt' | 'recurring' | 'webhook' | 'csv';
export type CaptureConfidence = 'high' | 'medium' | 'low';
export type AutoBackupFrequency = 'off' | 'daily' | 'weekly' | 'monthly';

export interface SyncableEntity {
  id: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type AccountKind = 'bank' | 'cash' | 'wallet' | 'credit_card';

export interface Account extends SyncableEntity {
  name: string;
  icon: string;
  color: string;
  initialBalanceMinor: number;
  includeInTotal: boolean;
  sortOrder: number;
  accountKind?: AccountKind;
  creditLimitMinor?: number | null;
  statementDay?: number | null;
  dueDay?: number | null;
}

export interface Category extends SyncableEntity {
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  sortOrder: number;
}

export interface TransactionLineItem {
  id: string;
  title: string;
  amountMinor: number;
  quantity?: number;
  note?: string;
}

export interface Transaction extends SyncableEntity {
  type: TransactionType;
  amountMinor: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  note: string;
  occurredAt: string;
  items?: TransactionLineItem[];
  externalRef?: string | null;
  captureFingerprint?: string | null;
}

export interface Budget extends SyncableEntity {
  categoryId: string;
  monthKey: string; // YYYY-MM
  limitMinor: number;
}

export interface AppSettings {
  currencyCode: string;
  currencySymbol: string;
  currencyPosition: CurrencyPosition;
  decimalPlaces: number;
  themeMode: ThemeMode;
  accentColor: string;
  fontFamily?: FontPresetId;
  fontScale?: FontScale;
  firstDayOfMonth: number;
  firstDayOfWeek: number; // 0 = Sunday, 1 = Monday
  passcodeHash: string | null;
  biometricEnabled: boolean;
  deviceLockEnabled?: boolean;
  reminderEnabled: boolean;
  reminderTime: string; // HH:mm
  lastSyncAt: string | null;
  autoCaptureEnabled?: boolean;
  autoPostCaptured?: boolean;
  capturePopupEnabled?: boolean;
  defaultCaptureAccountId?: string | null;
  autoBackupFrequency?: AutoBackupFrequency;
  autoBackupMaxCopies?: number;
  autoBackupFolderUri?: string | null;
  autoBackupFolderLabel?: string;
  lastAutoBackupAt?: string | null;
  monthlySafeSpendBaseMinor?: number | null;
  includeGoalReserveInSafeSpend?: boolean;
  includeRecurringBillsInSafeSpend?: boolean;
}

export interface RecurringRule extends SyncableEntity {
  type: TransactionType;
  amountMinor: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  note: string;
  frequency: RecurringFrequency;
  nextRunAt: string;
  autoCreate: boolean;
  isActive: boolean;
}

export interface CapturedDraft {
  id: string;
  source: CaptureSource;
  rawText: string;
  type: TransactionType;
  amountMinor: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  merchant: string;
  note: string;
  occurredAt: string;
  items?: TransactionLineItem[];
  externalRef?: string | null;
  captureFingerprint?: string | null;
  dedupeHash: string;
  confidence: CaptureConfidence;
  createdAt: string;
}

export interface CaptureIngestRequest {
  text?: string;
  source?: CaptureSource;
  type?: TransactionType;
  amount?: number;
  merchant?: string;
  accountName?: string;
  categoryName?: string;
  note?: string;
  occurredAt?: string;
}

export interface CaptureIngestResponse {
  captured: boolean;
  duplicate: boolean;
  reason?: string;
  transaction?: Transaction;
}

export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares' | 'itemized';

export interface SplitMember extends SyncableEntity {
  name: string;
  phoneOrUpi?: string;
  isSelf?: boolean;
  sortOrder: number;
}

export interface SplitGroup extends SyncableEntity {
  name: string;
  icon: string;
  color: string;
  memberIds: string[];
  simplifyDebts: boolean;
}

export interface SplitPayer {
  memberId: string;
  paidMinor: number;
}

export interface SplitShare {
  memberId: string;
  owedMinor: number;
  weightOrPercent?: number;
}

export interface SplitItemAssignment {
  itemId: string;
  title: string;
  amountMinor: number;
  sharedByMemberIds: string[];
}

export interface SplitExpense extends SyncableEntity {
  groupId: string | null;
  title: string;
  totalMinor: number;
  splitMode: SplitMode;
  payers: SplitPayer[];
  shares: SplitShare[];
  itemAssignments?: SplitItemAssignment[];
  isSettlement?: boolean;
  occurredAt: string;
  note: string;
  linkedTransactionId?: string | null;
}

export interface MerchantRule extends SyncableEntity {
  matchPattern: string;
  cleanName: string;
  categoryId: string | null;
  accountId: string | null;
  autoSplitGroupId?: string | null;
  autoSplitMemberIds?: string[];
  hitCount: number;
  isActive: boolean;
}

export interface GoalPotContribution {
  id: string;
  amountMinor: number;
  note: string;
  accountId: string | null;
  occurredAt: string;
  linkedTransactionId?: string | null;
}

export interface GoalPot extends SyncableEntity {
  name: string;
  icon: string;
  color: string;
  targetMinor: number;
  savedMinor: number;
  monthlyAutoSaveMinor: number;
  targetDate: string | null;
  linkedAccountId: string | null;
  isArchived: boolean;
  contributions: GoalPotContribution[];
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  settings: AppSettings;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurringRules?: RecurringRule[];
  splitMembers?: SplitMember[];
  splitGroups?: SplitGroup[];
  splitExpenses?: SplitExpense[];
  merchantRules?: MerchantRule[];
  goalPots?: GoalPot[];
}

export interface SyncChangeSet {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
}

export interface SyncPushRequest {
  deviceId: string;
  changes: SyncChangeSet;
}

export interface SyncPushResponse {
  serverTime: string;
  appliedCounts: {
    accounts: number;
    categories: number;
    transactions: number;
    budgets: number;
  };
}

export interface SyncPullResponse {
  serverTime: string;
  changes: SyncChangeSet;
}

export interface AuthUserDto {
  id: string;
  email: string;
  name: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUserDto;
}
