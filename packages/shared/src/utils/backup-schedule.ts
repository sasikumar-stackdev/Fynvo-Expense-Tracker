import { AutoBackupFrequency } from '../models/entities.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getAutoBackupIntervalMs(frequency: AutoBackupFrequency): number {
  switch (frequency) {
    case 'daily':
      return MS_PER_DAY;
    case 'weekly':
      return 7 * MS_PER_DAY;
    case 'monthly':
      return 30 * MS_PER_DAY;
    case 'off':
    default:
      return Number.POSITIVE_INFINITY;
  }
}

export function isAutoBackupDue(
  frequency: AutoBackupFrequency | undefined,
  lastAutoBackupAt: string | null | undefined,
  nowDate = new Date()
): boolean {
  const effectiveFreq = frequency ?? 'weekly';
  if (effectiveFreq === 'off') return false;
  if (!lastAutoBackupAt) return true;

  const lastMs = new Date(lastAutoBackupAt).getTime();
  if (!Number.isFinite(lastMs)) return true;

  const intervalMs = getAutoBackupIntervalMs(effectiveFreq);
  return nowDate.getTime() - lastMs >= intervalMs;
}

export function getNextAutoBackupDate(
  frequency: AutoBackupFrequency | undefined,
  lastAutoBackupAt: string | null | undefined,
  nowDate = new Date()
): Date | null {
  const effectiveFreq = frequency ?? 'weekly';
  if (effectiveFreq === 'off') return null;

  const intervalMs = getAutoBackupIntervalMs(effectiveFreq);
  if (!lastAutoBackupAt) return nowDate;

  const lastMs = new Date(lastAutoBackupAt).getTime();
  if (!Number.isFinite(lastMs)) return nowDate;
  return new Date(lastMs + intervalMs);
}

export function clampBackupMaxCopies(copies: number | undefined): number {
  const numeric = Math.round(copies ?? 5);
  if (!Number.isFinite(numeric)) return 5;
  return Math.max(1, Math.min(30, numeric));
}
