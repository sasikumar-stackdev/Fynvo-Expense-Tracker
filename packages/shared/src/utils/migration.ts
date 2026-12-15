import { AppSettings, BackupPayload, FontPresetId, FontScale, GoalPot, SplitMember, Transaction } from '../models/entities.js';
import { clampBackupMaxCopies } from './backup-schedule.js';

const VALID_FONT_FAMILIES = new Set<FontPresetId>([
  'jakarta',
  'inter',
  'manrope',
  'poppins',
  'dm-sans',
  'space-grotesk',
  'system'
]);

const VALID_FONT_SCALES = new Set<FontScale>(['compact', 'default', 'comfortable', 'large']);

/**
 * Safely migrates v1.0 / older AppSettings records onto the v2.0 schema without losing user preferences.
 * Converts legacy custom 4-digit passcode/biometric settings to native device lock.
 */
export function migrateLegacySettings(
  raw: Partial<AppSettings> | null | undefined,
  defaults: AppSettings
): AppSettings {
  const merged: AppSettings = { ...defaults, ...(raw ?? {}) };

  const hadLegacyLock = Boolean(raw?.biometricEnabled || raw?.passcodeHash);
  if (raw?.deviceLockEnabled === undefined && hadLegacyLock) {
    merged.deviceLockEnabled = true;
    merged.biometricEnabled = true;
    merged.passcodeHash = null;
  } else {
    merged.deviceLockEnabled = Boolean(merged.deviceLockEnabled ?? merged.biometricEnabled);
    merged.biometricEnabled = merged.deviceLockEnabled;
    if (merged.deviceLockEnabled) {
      merged.passcodeHash = null;
    }
  }

  const freq = merged.autoBackupFrequency;
  merged.autoBackupFrequency =
    freq === 'off' || freq === 'daily' || freq === 'weekly' || freq === 'monthly'
      ? freq
      : 'weekly';
  merged.autoBackupMaxCopies = clampBackupMaxCopies(merged.autoBackupMaxCopies);
  merged.autoBackupFolderLabel =
    merged.autoBackupFolderLabel?.trim() || 'Documents/Fynvo Backups';
  merged.includeGoalReserveInSafeSpend = merged.includeGoalReserveInSafeSpend ?? true;
  merged.includeRecurringBillsInSafeSpend = merged.includeRecurringBillsInSafeSpend ?? true;
  merged.monthlySafeSpendBaseMinor =
    typeof merged.monthlySafeSpendBaseMinor === 'number' && merged.monthlySafeSpendBaseMinor > 0
      ? Math.round(merged.monthlySafeSpendBaseMinor)
      : null;

  merged.fontFamily =
    merged.fontFamily && VALID_FONT_FAMILIES.has(merged.fontFamily) ? merged.fontFamily : 'jakarta';
  merged.fontScale =
    merged.fontScale && VALID_FONT_SCALES.has(merged.fontScale) ? merged.fontScale : 'default';

  return merged;
}

export interface NormalizedRestorePayload {
  settings: AppSettings;
  accounts: BackupPayload['accounts'];
  categories: BackupPayload['categories'];
  transactions: Transaction[];
  budgets: BackupPayload['budgets'];
  recurringRules: NonNullable<BackupPayload['recurringRules']>;
  splitMembers: SplitMember[];
  splitGroups: NonNullable<BackupPayload['splitGroups']>;
  splitExpenses: NonNullable<BackupPayload['splitExpenses']>;
  merchantRules: NonNullable<BackupPayload['merchantRules']>;
  goalPots: GoalPot[];
}

/**
 * Upgrades and normalizes both v1.0 backups (which lack splits, items, rules, and auto-backup settings)
 * and v2.0 backups into complete v2.0 collections ready for IndexedDB restore.
 */
export function normalizeBackupPayloadForRestore(
  payload: BackupPayload,
  defaultSettings: AppSettings,
  nowIso = new Date().toISOString()
): NormalizedRestorePayload {
  const settings = migrateLegacySettings(payload.settings, defaultSettings);

  let splitMembers = Array.isArray(payload.splitMembers) ? [...payload.splitMembers] : [];
  if (!splitMembers.some((m) => !m.deletedAt && m.isSelf)) {
    splitMembers = [
      {
        id: 'member-self',
        name: 'You',
        isSelf: true,
        sortOrder: 0,
        updatedAt: nowIso,
        deletedAt: null
      },
      ...splitMembers
    ];
  }

  const transactions: Transaction[] = (Array.isArray(payload.transactions) ? payload.transactions : []).map(
    (tx) => ({
      ...tx,
      note: tx.note ?? '',
      toAccountId: tx.toAccountId ?? null,
      categoryId: tx.categoryId ?? null
    })
  );

  return {
    settings,
    accounts: Array.isArray(payload.accounts) ? payload.accounts : [],
    categories: Array.isArray(payload.categories) ? payload.categories : [],
    transactions,
    budgets: Array.isArray(payload.budgets) ? payload.budgets : [],
    recurringRules: Array.isArray(payload.recurringRules) ? payload.recurringRules : [],
    splitMembers,
    splitGroups: Array.isArray(payload.splitGroups) ? payload.splitGroups : [],
    splitExpenses: Array.isArray(payload.splitExpenses) ? payload.splitExpenses : [],
    merchantRules: Array.isArray(payload.merchantRules) ? payload.merchantRules : [],
    goalPots: Array.isArray(payload.goalPots) ? payload.goalPots : []
  };
}
