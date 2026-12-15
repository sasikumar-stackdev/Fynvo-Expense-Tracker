import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonIcon, ModalController, ToastController } from '@ionic/angular/standalone';
import { AutoBackupFrequency } from '@fynvo/shared';
import { AutoBackupService } from '../../../core/auto-backup.service';
import { ExportService } from '../../../core/export.service';
import { FinanceStore } from '../../../core/finance.store';
import { ImportModalComponent } from '../../import-modal/import-modal.component';

@Component({
  selector: 'app-settings-backup-section',
  standalone: true,
  imports: [CommonModule, FormsModule, IonButton, IonIcon],
  template: `
    <section class="settings-card mm-card">
      <h3><ion-icon name="download-outline"></ion-icon> Import, Export, Backup &amp; Restore</h3>
      <p class="mm-muted">Works 100% offline on Windows Desktop (.exe), Android, and iOS.</p>
      <div class="btn-row">
        <ion-button (click)="openCsvImporter()">Import Bank Statement (Excel / CSV)</ion-button>
        <ion-button fill="outline" (click)="runExportCsv()">Export CSV</ion-button>
        <ion-button fill="outline" (click)="runExportPdf()">Export PDF Report</ion-button>
        <ion-button fill="outline" (click)="runBackup()">Save JSON Backup</ion-button>
        <ion-button fill="outline" color="secondary" (click)="triggerRestore(fileInput)">
          Restore Backup
        </ion-button>
        <input #fileInput type="file" accept=".json,application/json,text/plain" hidden (change)="onFileSelected($event)" />
      </div>

      <div class="auto-backup-box">
        <div class="subcard-head">
          <strong>Scheduled Local Auto-Backups</strong>
          <span class="mm-muted small-copy">
            @if (store.settings().lastAutoBackupAt; as lastAt) {
              Last saved {{ lastAt | date:'medium' }}
            } @else {
              No automatic backup saved yet
            }
          </span>
        </div>

        <div class="form-grid">
          <label>Backup Frequency
            <select
              class="mm-input"
              [ngModel]="autoBackup.frequency()"
              (ngModelChange)="onAutoBackupFrequencyChange($event)"
            >
              <option value="off">Off (Manual only)</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly (Recommended)</option>
              <option value="monthly">Monthly</option>
            </select>
          </label>

          <label>Rolling Copies Kept
            <select
              class="mm-input"
              [ngModel]="autoBackup.maxCopies()"
              (ngModelChange)="store.updateSettings({ autoBackupMaxCopies: +$event })"
            >
              <option [value]="3">Keep 3 copies</option>
              <option [value]="5">Keep 5 copies</option>
              <option [value]="10">Keep 10 copies</option>
              <option [value]="20">Keep 20 copies</option>
            </select>
          </label>
        </div>

        <div class="folder-row">
          <div class="folder-info">
            <ion-icon name="folder-open-outline"></ion-icon>
            <div>
              <div class="capture-check-title">Backup Folder: {{ autoBackup.folderLabel() }}</div>
              <div class="mm-muted small-copy">
                @if (autoBackup.nextScheduledAt(); as nextAt) {
                  Next check after {{ nextAt | date:'mediumDate' }}
                } @else {
                  Automatic schedule paused
                }
              </div>
            </div>
          </div>
          <div class="btn-row">
            @if (autoBackup.isAndroidNative) {
              <ion-button size="small" fill="outline" (click)="pickBackupFolder()">
                Choose Folder
              </ion-button>
              @if (store.settings().autoBackupFolderUri) {
                <ion-button size="small" fill="clear" (click)="resetBackupFolder()">
                  Use Default
                </ion-button>
              }
            }
            <ion-button size="small" [disabled]="autoBackup.running()" (click)="runAutoBackupNow()">
              {{ autoBackup.running() ? 'Saving...' : 'Back Up Now' }}
            </ion-button>
          </div>
        </div>

        @if (autoBackup.recentCopies().length > 0) {
          <div class="copies-list">
            @for (copy of autoBackup.recentCopies().slice(0, 3); track copy.filename) {
              <div class="copy-row">
                <span class="mm-muted small-copy">
                  {{ copy.createdAt | date:'medium' }}
                </span>
                <ion-button size="small" fill="clear" (click)="restoreAutoCopy(copy.filename)">
                  Restore
                </ion-button>
              </div>
            }
          </div>
        }
      </div>
    </section>
  `,
  styles: [`
    .settings-card {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .settings-card h3 {
      margin: 0;
      font-size: calc(16.5px * var(--mm-font-scale, 1));
      font-weight: 800;
      letter-spacing: -0.018em;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
      gap: 10px;
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: calc(12px * var(--mm-font-scale, 1));
      font-weight: 600;
      color: var(--mm-text-muted);
    }
    .mm-input {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      color: var(--mm-text);
      font-size: calc(14px * var(--mm-font-scale, 1));
    }
    .btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .auto-backup-box {
      margin-top: 4px;
      padding: 12px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .subcard-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .capture-check-title {
      font-size: calc(13px * var(--mm-font-scale, 1));
      font-weight: 600;
      color: var(--mm-text);
      line-height: 1.35;
    }
    .small-copy {
      font-size: calc(12px * var(--mm-font-scale, 1));
    }
    .folder-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
    }
    .folder-info {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .folder-info ion-icon {
      font-size: 20px;
      color: var(--mm-accent-readable);
    }
    .copies-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      border-top: 1px dashed var(--mm-border);
      padding-top: 6px;
    }
    .copy-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
    }
  `]
})
export class SettingsBackupSectionComponent {
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);
  readonly store = inject(FinanceStore);
  readonly autoBackup = inject(AutoBackupService);
  readonly exportService = inject(ExportService);

  async openCsvImporter(): Promise<void> {
    const modal = await this.modalCtrl.create({ component: ImportModalComponent });
    await modal.present();
  }

  async runExportCsv(): Promise<void> {
    const ok = await this.exportService.exportCsv();
    if (ok) await this.notify('CSV exported successfully.');
  }

  async runExportPdf(): Promise<void> {
    const ok = await this.exportService.exportPdf();
    if (ok) await this.notify('PDF report exported successfully.');
  }

  async runBackup(): Promise<void> {
    const ok = await this.exportService.exportBackupJson();
    if (ok) await this.notify('JSON backup saved.');
  }

  async triggerRestore(input: HTMLInputElement): Promise<void> {
    if (window.electronBridge?.isDesktop) {
      try {
        const restored = await this.exportService.importBackupFromFile();
        if (restored) await this.notify('Backup restored successfully.');
      } catch (err) {
        await this.notify(err instanceof Error ? err.message : 'Restore failed');
      }
      return;
    }
    input.click();
  }

  async onFileSelected(event: Event): Promise<void> {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;
    try {
      await this.exportService.importBackupFromFile(file);
      await this.notify('Backup restored successfully.');
    } catch (err) {
      await this.notify(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      target.value = '';
    }
  }

  async onAutoBackupFrequencyChange(freq: string): Promise<void> {
    const valid: AutoBackupFrequency =
      freq === 'off' || freq === 'daily' || freq === 'monthly' ? freq : 'weekly';
    await this.store.updateSettings({ autoBackupFrequency: valid });
  }

  async pickBackupFolder(): Promise<void> {
    const res = await this.autoBackup.pickAndroidBackupFolder();
    if (res.picked) {
      await this.notify(`Auto-backup folder set to ${res.label}.`);
    }
  }

  async resetBackupFolder(): Promise<void> {
    await this.autoBackup.resetDefaultFolder();
    await this.notify('Auto-backup folder reset to Documents/Fynvo Backups.');
  }

  async runAutoBackupNow(): Promise<void> {
    const res = await this.autoBackup.performBackup();
    if (res.saved) {
      await this.notify(`Backup saved to ${res.location} (${res.keptCopies} rolling copy/copies).`);
    } else {
      await this.notify(res.error || 'Auto-backup failed.');
    }
  }

  async restoreAutoCopy(filename: string): Promise<void> {
    try {
      const restored = await this.autoBackup.restoreCopy(filename);
      if (restored) {
        await this.notify('Auto-backup snapshot restored.');
      }
    } catch (err) {
      await this.notify(err instanceof Error ? err.message : 'Restore failed');
    }
  }

  private async notify(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 2400, position: 'bottom' });
    await toast.present();
  }
}
