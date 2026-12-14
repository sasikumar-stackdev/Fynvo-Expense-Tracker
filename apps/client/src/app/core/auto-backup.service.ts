import { computed, inject, Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import {
  AutoBackupFrequency,
  BackupPayload,
  clampBackupMaxCopies,
  getNextAutoBackupDate,
  isAutoBackupDue
} from '@fynvo/shared';
import { FinanceStore } from './finance.store';
import { FynvoDeviceNative } from './fynvo-device.plugin';

const INTERNAL_BACKUP_DIR = 'fynvo-auto-backups';
const BACKUP_FILE_PREFIX = 'fynvo-auto-backup-';

export interface LocalAutoBackupEntry {
  filename: string;
  createdAt: string;
  sizeBytes: number;
}

export interface AutoBackupRunResult {
  saved: boolean;
  location: string;
  keptCopies: number;
  filename?: string;
  error?: string;
}

@Injectable({ providedIn: 'root' })
export class AutoBackupService {
  private readonly store = inject(FinanceStore);
  private runInFlight = false;

  readonly isAndroidNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  readonly running = signal(false);
  readonly recentCopies = signal<LocalAutoBackupEntry[]>([]);

  readonly frequency = computed<AutoBackupFrequency>(
    () => this.store.settings().autoBackupFrequency ?? 'weekly'
  );
  readonly maxCopies = computed(() =>
    clampBackupMaxCopies(this.store.settings().autoBackupMaxCopies)
  );
  readonly folderLabel = computed(
    () => this.store.settings().autoBackupFolderLabel || 'Documents/Fynvo Backups'
  );
  readonly nextScheduledAt = computed(() =>
    getNextAutoBackupDate(this.frequency(), this.store.settings().lastAutoBackupAt)
  );

  async init(): Promise<void> {
    await this.refreshRecentCopies();
    await this.runIfDue();
  }

  async runIfDue(nowDate = new Date()): Promise<boolean> {
    if (this.runInFlight) return false;
    const freq = this.frequency();
    if (freq === 'off') return false;

    const hasUserData =
      this.store.activeTransactions().length > 0 ||
      this.store.activeSplitExpenses().length > 0 ||
      this.store.activeMerchantRules().length > 0;
    if (!hasUserData) return false;

    if (!isAutoBackupDue(freq, this.store.settings().lastAutoBackupAt, nowDate)) {
      return false;
    }

    const res = await this.performBackup(nowDate);
    return res.saved;
  }

  async performBackup(nowDate = new Date()): Promise<AutoBackupRunResult> {
    if (this.runInFlight) {
      return { saved: false, location: this.folderLabel(), keptCopies: this.recentCopies().length };
    }

    this.runInFlight = true;
    this.running.set(true);
    try {
      const payload = this.store.createBackupPayload();
      const json = JSON.stringify(payload, null, 2);
      const stamp = nowDate.toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `${BACKUP_FILE_PREFIX}${stamp}.json`;
      const keepLimit = this.maxCopies();

      // Always keep rolling copies in Capacitor internal Data directory for instant 1-tap restore
      await this.writeInternalRollingCopy(filename, json, keepLimit);

      let location = 'App Internal Auto-Backups';
      let keptCopies = keepLimit;

      if (this.isAndroidNative) {
        try {
          const nativeRes = await FynvoDeviceNative.writeRollingBackup({
            filename,
            content: json,
            folderUri: this.store.settings().autoBackupFolderUri ?? null,
            maxCopies: keepLimit
          });
          if (nativeRes.saved) {
            location = nativeRes.folderLabel || this.folderLabel();
            keptCopies = nativeRes.keptCopies ?? keepLimit;
          }
        } catch {
          // Internal rolling backup copy above already succeeded safely
        }
      }

      await this.store.updateSettings({
        lastAutoBackupAt: nowDate.toISOString(),
        ...(this.isAndroidNative && location !== 'App Internal Auto-Backups'
          ? { autoBackupFolderLabel: location }
          : {})
      });
      await this.refreshRecentCopies();

      return {
        saved: true,
        location,
        keptCopies: this.recentCopies().length || keptCopies,
        filename
      };
    } catch (err) {
      return {
        saved: false,
        location: this.folderLabel(),
        keptCopies: this.recentCopies().length,
        error: err instanceof Error ? err.message : 'Auto-backup failed'
      };
    } finally {
      this.runInFlight = false;
      this.running.set(false);
    }
  }

  async pickAndroidBackupFolder(): Promise<{ picked: boolean; label?: string }> {
    if (!this.isAndroidNative) return { picked: false };
    try {
      const res = await FynvoDeviceNative.pickBackupFolder();
      if (!res.picked || !res.uri) return { picked: false };
      const label = res.displayName || 'Custom Folder';
      await this.store.updateSettings({
        autoBackupFolderUri: res.uri,
        autoBackupFolderLabel: label
      });
      return { picked: true, label };
    } catch {
      return { picked: false };
    }
  }

  async resetDefaultFolder(): Promise<void> {
    await this.store.updateSettings({
      autoBackupFolderUri: null,
      autoBackupFolderLabel: 'Documents/Fynvo Backups'
    });
  }

  async refreshRecentCopies(): Promise<void> {
    try {
      await this.ensureInternalDir();
      const listing = await Filesystem.readdir({
        path: INTERNAL_BACKUP_DIR,
        directory: Directory.Data
      });
      const copies: LocalAutoBackupEntry[] = listing.files
        .filter((f) => f.name.startsWith(BACKUP_FILE_PREFIX) && f.name.endsWith('.json'))
        .map((f) => ({
          filename: f.name,
          createdAt: parseTimestampFromFilename(f.name, f.mtime),
          sizeBytes: f.size ?? 0
        }))
        .sort((a, b) => b.filename.localeCompare(a.filename));
      this.recentCopies.set(copies);
    } catch {
      this.recentCopies.set([]);
    }
  }

  async restoreCopy(filename: string): Promise<BackupPayload | null> {
    const read = await Filesystem.readFile({
      path: `${INTERNAL_BACKUP_DIR}/${filename}`,
      directory: Directory.Data,
      encoding: Encoding.UTF8
    });
    const raw = typeof read.data === 'string' ? read.data : '';
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BackupPayload;
    if (!parsed || !Array.isArray(parsed.accounts) || !Array.isArray(parsed.categories)) {
      throw new Error('Invalid backup file format.');
    }
    await this.store.restoreBackupPayload(parsed);
    return parsed;
  }

  private async ensureInternalDir(): Promise<void> {
    try {
      await Filesystem.mkdir({
        path: INTERNAL_BACKUP_DIR,
        directory: Directory.Data,
        recursive: true
      });
    } catch {
      // Directory already exists
    }
  }

  private async writeInternalRollingCopy(
    filename: string,
    json: string,
    maxCopies: number
  ): Promise<void> {
    await this.ensureInternalDir();
    await Filesystem.writeFile({
      path: `${INTERNAL_BACKUP_DIR}/${filename}`,
      data: json,
      directory: Directory.Data,
      encoding: Encoding.UTF8
    });

    const listing = await Filesystem.readdir({
      path: INTERNAL_BACKUP_DIR,
      directory: Directory.Data
    });
    const files = listing.files
      .filter((f) => f.name.startsWith(BACKUP_FILE_PREFIX) && f.name.endsWith('.json'))
      .map((f) => f.name)
      .sort()
      .reverse();

    for (let i = maxCopies; i < files.length; i++) {
      await Filesystem.deleteFile({
        path: `${INTERNAL_BACKUP_DIR}/${files[i]!}`,
        directory: Directory.Data
      });
    }
  }
}

function parseTimestampFromFilename(name: string, fallbackMtime?: number): string {
  const match = name.match(/fynvo-auto-backup-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[1]}T${match[2]}:${match[3]}:${match[4]}.000Z`;
  }
  return fallbackMtime ? new Date(fallbackMtime).toISOString() : new Date().toISOString();
}
