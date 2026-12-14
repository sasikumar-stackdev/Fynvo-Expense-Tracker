import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonIcon,
  IonMenuButton,
  IonTitle,
  IonToggle,
  IonToolbar,
  ModalController,
  ToastController
} from '@ionic/angular/standalone';
import { AutoBackupFrequency, DEFAULT_CURRENCIES, ThemeMode } from '@fynvo/shared';
import { AutoBackupService } from '../../core/auto-backup.service';
import { AutoCaptureService } from '../../core/auto-capture.service';
import { ExportService } from '../../core/export.service';
import { FinanceStore } from '../../core/finance.store';
import { PinService } from '../../core/pin.service';
// import { SyncClientService } from '../../core/sync-client.service';
import { ACCENT_PRESETS } from '../../core/theme.service';
import {
  DisclosurePermissionMode,
  PermissionDisclosureModalComponent
} from '../../shared/permission-disclosure-modal.component';
import { ImportModalComponent } from '../import-modal/import-modal.component';
import { MerchantRulesModalComponent } from './merchant-rules-modal.component';
import { RecurringModalComponent } from '../recurring/recurring-modal.component';

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonTitle,
    IonButton,
    IonIcon,
    IonContent,
    IonCheckbox,
    IonToggle
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-menu-button class="mm-mobile-only"></ion-menu-button>
        </ion-buttons>
        <ion-title>Settings, Export & Sync</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="settings-wrap">
        <!-- Appearance -->
        <section class="settings-card mm-card">
          <h3><ion-icon name="contrast-outline"></ion-icon> Appearance & Theme</h3>
          <div class="theme-pills">
            @for (mode of ['light', 'dark', 'system']; track mode) {
              <button
                type="button"
                class="pill-btn"
                [class.active]="store.settings().themeMode === mode"
                (click)="setTheme(mode)"
              >
                {{ mode | titlecase }}
              </button>
            }
          </div>

          <div class="accent-row">
            <span class="mm-muted">Solid Color Theme</span>
            <div class="swatches">
              @for (preset of accentPresets; track preset.hex) {
                <button
                  type="button"
                  class="solid-theme-pill"
                  [class.active]="store.settings().accentColor.toLowerCase() === preset.hex.toLowerCase()"
                  (click)="store.updateSettings({ accentColor: preset.hex })"
                >
                  <span class="swatch-dot" [style.background]="preset.hex"></span>
                  <span>{{ preset.name }}</span>
                </button>
              }
            </div>
          </div>
        </section>

        <!-- Currency & Formatting -->
        <section class="settings-card mm-card">
          <h3><ion-icon name="globe-outline"></ion-icon> Currency & Formatting</h3>
          <div class="form-grid">
            <label>Currency Preset
              <select
                class="mm-input"
                [ngModel]="store.settings().currencyCode"
                (ngModelChange)="onSelectCurrencyPreset($event)"
              >
                @for (c of currencies; track c.code) {
                  <option [value]="c.code">{{ c.code }} ({{ c.symbol }}) — {{ c.name }}</option>
                }
                <option value="CUSTOM">Custom Currency...</option>
              </select>
            </label>

            <label>Custom Symbol
              <input
                type="text"
                class="mm-input"
                [ngModel]="store.settings().currencySymbol"
                (ngModelChange)="store.updateSettings({ currencySymbol: $event || '₹' })"
              />
            </label>

            <label>Custom Code
              <input
                type="text"
                class="mm-input"
                [ngModel]="store.settings().currencyCode"
                (ngModelChange)="store.updateSettings({ currencyCode: ($event || 'INR').toUpperCase() })"
              />
            </label>

            <label>Decimal Places
              <select
                class="mm-input"
                [ngModel]="store.settings().decimalPlaces"
                (ngModelChange)="store.updateSettings({ decimalPlaces: +$event })"
              >
                <option [value]="0">0 (e.g. ₹100)</option>
                <option [value]="2">2 (e.g. ₹100.00)</option>
              </select>
            </label>
          </div>
        </section>

        <!-- Export & Local Backup -->
        <section class="settings-card mm-card">
          <h3><ion-icon name="download-outline"></ion-icon> Import, Export, Backup & Restore</h3>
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

        <!-- Auto Expense Capture & Recurring Rules -->
        <section class="settings-card mm-card">
          <h3><ion-icon name="sparkles-outline"></ion-icon> Auto Expense Capture & Recurring</h3>
          <p class="mm-muted">
            Works 100% offline with zero required permissions. Share any transaction text or UPI receipt image to Fynvo, use Scheduled Recurring / Excel & CSV Import, or optionally enable Notification Capture & Over-App Popup below (no SMS permissions needed).
          </p>

          <div class="form-grid">
            <label>Default Capture Account
              <select
                class="mm-input"
                [ngModel]="store.settings().defaultCaptureAccountId ?? store.activeAccounts().at(0)?.id ?? ''"
                (ngModelChange)="store.updateSettings({ defaultCaptureAccountId: $event || null })"
              >
                @for (acc of store.activeAccounts(); track acc.id) {
                  <option [value]="acc.id">{{ acc.name }}</option>
                }
              </select>
            </label>
          </div>

          <div class="capture-check-row" (click)="toggleAutoPostCaptured()">
            <ion-checkbox
              aria-label="Auto-Save high-confidence alerts (unchecked = Pending Review inbox)"
              [checked]="store.settings().autoPostCaptured ?? false"
              (ionChange)="store.updateSettings({ autoPostCaptured: $event.detail.checked })"
              (click)="$event.stopPropagation()"
            ></ion-checkbox>
            <div class="capture-check-copy">
              <div class="capture-check-title">Auto-Save high-confidence alerts</div>
              <div class="mm-muted capture-check-sub">Saves silently with no popup (uncheck for quick popup / Pending Review)</div>
            </div>
          </div>

          @if (!(store.settings().autoPostCaptured ?? false)) {
            <div class="capture-check-row" (click)="toggleCapturePopup()">
              <ion-checkbox
                aria-label="Show confirmation popup when a transaction is captured"
                [checked]="store.settings().capturePopupEnabled ?? true"
                (ionChange)="store.updateSettings({ capturePopupEnabled: $event.detail.checked })"
                (click)="$event.stopPropagation()"
              ></ion-checkbox>
              <div class="capture-check-copy">
                <div class="capture-check-title">Confirmation popup over mobile UI</div>
                <div class="mm-muted capture-check-sub">Ask Save / Edit / Dismiss immediately when an alert is captured</div>
              </div>
            </div>
          }

          <div class="btn-row">
            <ion-button fill="outline" (click)="openRecurringRules()">
              <ion-icon slot="start" name="repeat-outline"></ion-icon>
              Manage Recurring Rules ({{ store.activeRecurringRules().length }})
            </ion-button>

            <ion-button fill="outline" (click)="openMerchantRules()">
              <ion-icon slot="start" name="sparkles-outline"></ion-icon>
              Payee &amp; Auto-Split Rules ({{ store.activeMerchantRules().length }})
            </ion-button>

            @if (autoCapture.isAndroid) {
              @if (!autoCapture.permissionGranted()) {
                <ion-button (click)="requestNotificationAccessWithDisclosure()">
                  Grant Notification Access
                </ion-button>
              } @else {
                <ion-button
                  [color]="autoCapture.nativeEnabled() ? 'success' : 'primary'"
                  (click)="toggleAndroidCapture()"
                >
                  {{ autoCapture.nativeEnabled() ? 'Notification Capture: ON' : 'Enable Notification Capture' }}
                </ion-button>
              }

              <ion-button
                fill="outline"
                [color]="autoCapture.overlayGranted() ? 'success' : 'primary'"
                (click)="requestOverlayAccessWithDisclosure()"
              >
                {{ autoCapture.overlayGranted() ? 'Over-App Popup: ON' : 'Allow Over-App Popup' }}
              </ion-button>

              @if (!autoCapture.notificationsGranted()) {
                <ion-button fill="outline" (click)="requestBannerPermission()">
                  Allow Alert Banners
                </ion-button>
              }

              <ion-button fill="clear" size="small" (click)="autoCapture.openAppDetailsSettings()">
                App Permissions &amp; Background Pop-ups
              </ion-button>
            }
          </div>

          <div class="sample-capture-row">
            <input
              type="text"
              class="mm-input"
              placeholder="Test alert parser e.g. Paid ₹245 to Swiggy via GPay"
              [ngModel]="sampleAlertText()"
              (ngModelChange)="sampleAlertText.set($event)"
            />
            <ion-button fill="outline" [disabled]="!sampleAlertText().trim()" (click)="testSampleCapture()">
              Test Capture
            </ion-button>
          </div>
        </section>

        <!-- Security / Native App Lock -->
        <section class="settings-card mm-card">
          <h3><ion-icon name="shield-checkmark-outline"></ion-icon> App Lock (Native Phone Security)</h3>
          <div class="capture-check-row" (click)="toggleDeviceLock(!pinService.deviceLockEnabled())">
            <ion-toggle
              aria-label="Protect Fynvo with Phone Biometrics or Screen Lock"
              [checked]="pinService.deviceLockEnabled()"
              (ionChange)="onDeviceLockToggleEvent($event.detail.checked)"
              (click)="$event.stopPropagation()"
            ></ion-toggle>
            <div class="capture-check-copy">
              <div class="capture-check-title">Unlock with Fingerprint, Face, or Phone Screen Lock</div>
              <div class="mm-muted capture-check-sub">
                @if (!pinService.isAndroidNative) {
                  Uses your Android phone's built-in BiometricPrompt &amp; screen lock (no custom Fynvo PIN to forget)
                } @else if (pinService.deviceCredentialSupported()) {
                  Uses your phone's own security so you never get locked out by a forgotten PIN
                } @else {
                  Set up a fingerprint, face unlock, or screen lock in Android Settings to enable this
                }
              </div>
            </div>
          </div>

          @if (pinService.deviceLockEnabled() && pinService.isAndroidNative && pinService.deviceCredentialSupported()) {
            <div class="btn-row">
              <ion-button fill="outline" (click)="pinService.lockNow()">Lock Now</ion-button>
            </div>
          }
        </section>

        <!-- Optional Cloud Sync (Node.js + Native MongoDB) - temporarily commented out
        <section class="settings-card mm-card">
          <h3><ion-icon name="sync-outline"></ion-icon> Cloud Sync (Node.js + MongoDB)</h3>
          <label>Sync Server URL
            <input
              type="url"
              class="mm-input"
              [ngModel]="sync.serverUrl()"
              (ngModelChange)="sync.setServerUrl($event)"
            />
          </label>

          @if (sync.session(); as sess) {
            <div class="sync-signed-in">
              <div>
                <strong>Signed in as {{ sess.user.name }}</strong>
                <div class="mm-muted">{{ sess.user.email }}</div>
                <div class="mm-muted">Last Sync: {{ store.settings().lastSyncAt ? (store.settings().lastSyncAt | date:'medium') : 'Never' }}</div>
              </div>
              <div class="btn-row">
                <ion-button [disabled]="sync.syncing()" (click)="runSync()">
                  {{ sync.syncing() ? 'Syncing...' : 'Sync Now' }}
                </ion-button>
                <ion-button fill="outline" (click)="generateWebhookKey()">
                  Generate iOS / Email Webhook Key
                </ion-button>
                <ion-button fill="outline" color="danger" (click)="sync.logout()">Sign Out</ion-button>
              </div>
              @if (sync.captureKey(); as key) {
                <div class="webhook-info mm-muted">
                  <strong>Webhook URL:</strong> {{ sync.serverUrl() }}/api/capture/ingest<br />
                  <strong>Header:</strong> <code>x-fynvo-key: {{ key }}</code>
                </div>
              }
            </div>
          } @else {
            <div class="form-grid">
              @if (authMode() === 'register') {
                <label>Name
                  <input type="text" class="mm-input" [ngModel]="authName()" (ngModelChange)="authName.set($event)" />
                </label>
              }
              <label>Email
                <input type="email" class="mm-input" [ngModel]="authEmail()" (ngModelChange)="authEmail.set($event)" />
              </label>
              <label>Password
                <input type="password" class="mm-input" [ngModel]="authPassword()" (ngModelChange)="authPassword.set($event)" />
              </label>
            </div>
            <div class="btn-row">
              <ion-button (click)="submitAuth()">
                {{ authMode() === 'login' ? 'Sign In' : 'Create Sync Account' }}
              </ion-button>
              <ion-button fill="clear" (click)="authMode.set(authMode() === 'login' ? 'register' : 'login')">
                {{ authMode() === 'login' ? 'Need an account? Register' : 'Already have an account? Sign In' }}
              </ion-button>
            </div>
          }
        </section>
        -->
      </div>
    </ion-content>
  `,
  styles: [`
    .settings-wrap {
      max-width: 860px;
      margin: 0 auto;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .settings-card {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .settings-card h3 {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .theme-pills {
      display: flex;
      gap: 8px;
    }
    .pill-btn {
      flex: 1;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      color: var(--mm-text);
      font-weight: 600;
      cursor: pointer;
    }
    .pill-btn.active {
      background: var(--ion-color-primary);
      color: #fff;
      border-color: var(--ion-color-primary);
    }
    .accent-row {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }
    .swatches {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .solid-theme-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      color: var(--mm-text);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: transform 0.14s var(--mm-ease), border-color 0.14s var(--mm-ease);
    }
    .solid-theme-pill:hover {
      transform: translateY(-1px);
    }
    .solid-theme-pill.active {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 12%, var(--mm-surface));
    }
    .swatch-dot {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      display: inline-block;
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px;
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      font-weight: 600;
      color: var(--mm-text-muted);
    }
    .mm-input {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      color: var(--mm-text);
      font-size: 14px;
    }
    .btn-row, .pin-setup-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .sync-signed-in {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    .capture-check-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      cursor: pointer;
    }
    .capture-check-row ion-checkbox {
      flex: 0 0 auto;
      --size: 18px;
      --checkbox-background-checked: var(--ion-color-primary);
      --border-color-checked: var(--ion-color-primary);
    }
    .capture-check-copy {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      flex: 1;
    }
    .capture-check-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--mm-text);
      line-height: 1.35;
    }
    .capture-check-sub {
      font-size: 12px;
      line-height: 1.35;
    }
    .sample-capture-row {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-wrap: wrap;
    }
    .sample-capture-row .mm-input {
      flex: 1;
      min-width: 220px;
    }
    .webhook-info {
      width: 100%;
      font-size: 12px;
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--mm-bg);
      word-break: break-all;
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
    .small-copy {
      font-size: 12px;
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
      color: var(--ion-color-primary);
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
export class SettingsPage {
  private readonly toastCtrl = inject(ToastController);
  private readonly modalCtrl = inject(ModalController);
  readonly store = inject(FinanceStore);
  readonly autoBackup = inject(AutoBackupService);
  readonly autoCapture = inject(AutoCaptureService);
  readonly exportService = inject(ExportService);
  readonly pinService = inject(PinService);
  // readonly sync = inject(SyncClientService);

  readonly currencies = DEFAULT_CURRENCIES;
  readonly accentPresets = ACCENT_PRESETS;

  readonly sampleAlertText = signal('Paid ₹245 to Swiggy via GPay');
  /* MongoDB Cloud Sync auth signals (commented out in Settings UI)
  readonly authMode = signal<'login' | 'register'>('login');
  readonly authName = signal('');
  readonly authEmail = signal('');
  readonly authPassword = signal('');
  */

  async setTheme(mode: string): Promise<void> {
    if (mode === 'light' || mode === 'dark' || mode === 'system') {
      await this.store.updateSettings({ themeMode: mode as ThemeMode });
    }
  }

  async onSelectCurrencyPreset(code: string): Promise<void> {
    const preset = this.currencies.find((c) => c.code === code);
    if (!preset) return;
    await this.store.updateSettings({
      currencyCode: preset.code,
      currencySymbol: preset.symbol,
      currencyPosition: preset.defaultPosition,
      decimalPlaces: preset.decimalPlaces
    });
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

  async onDeviceLockToggleEvent(checked: boolean): Promise<void> {
    if (checked === this.pinService.deviceLockEnabled()) return;
    await this.toggleDeviceLock(checked);
  }

  async toggleDeviceLock(nextEnabled: boolean): Promise<void> {
    const res = await this.pinService.setDeviceLockEnabled(nextEnabled);
    if (!res.ok) {
      await this.notify(res.error || 'Could not update native phone lock.');
      return;
    }
    await this.notify(
      nextEnabled
        ? 'Native Phone App Lock enabled.'
        : 'Native Phone App Lock disabled.'
    );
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

  /* MongoDB Cloud Sync handlers (commented out in Settings UI)
  async submitAuth(): Promise<void> {
    try {
      if (this.authMode() === 'register') {
        await this.sync.register(this.authName(), this.authEmail(), this.authPassword());
      } else {
        await this.sync.login(this.authEmail(), this.authPassword());
      }
      await this.notify('Signed in to sync server.');
    } catch (err) {
      await this.notify(err instanceof Error ? err.message : 'Authentication failed');
    }
  }

  async runSync(): Promise<void> {
    try {
      await this.sync.syncNow();
      await this.notify('Sync completed successfully.');
    } catch (err) {
      await this.notify(err instanceof Error ? err.message : 'Sync failed');
    }
  }
  */

  async openCsvImporter(): Promise<void> {
    const modal = await this.modalCtrl.create({ component: ImportModalComponent });
    await modal.present();
  }

  async openRecurringRules(): Promise<void> {
    const modal = await this.modalCtrl.create({ component: RecurringModalComponent });
    await modal.present();
  }

  async openMerchantRules(): Promise<void> {
    const modal = await this.modalCtrl.create({ component: MerchantRulesModalComponent });
    await modal.present();
  }

  async toggleAutoPostCaptured(): Promise<void> {
    const next = !(this.store.settings().autoPostCaptured ?? false);
    await this.store.updateSettings({ autoPostCaptured: next });
  }

  async toggleCapturePopup(): Promise<void> {
    const next = !(this.store.settings().capturePopupEnabled ?? true);
    await this.store.updateSettings({ capturePopupEnabled: next });
  }

  async requestNotificationAccessWithDisclosure(): Promise<void> {
    const accepted = await this.presentPermissionDisclosure('notifications');
    if (accepted) {
      await this.autoCapture.openNotificationAccessSettings();
    }
  }

  async requestOverlayAccessWithDisclosure(): Promise<void> {
    if (this.autoCapture.overlayGranted()) {
      await this.autoCapture.openOverlaySettings();
      return;
    }
    const accepted = await this.presentPermissionDisclosure('overlay');
    if (accepted) {
      await this.autoCapture.openOverlaySettings();
    }
  }

  private async presentPermissionDisclosure(mode: DisclosurePermissionMode): Promise<boolean> {
    const modal = await this.modalCtrl.create({
      component: PermissionDisclosureModalComponent,
      cssClass: 'fynvo-confirm-modal',
      componentProps: { mode }
    });
    await modal.present();
    const { role } = await modal.onDidDismiss();
    return role === 'confirm';
  }

  async requestBannerPermission(): Promise<void> {
    const granted = await this.autoCapture.requestNotificationPermission();
    await this.notify(granted ? 'Alert banner permission granted.' : 'Notification permission denied.');
  }

  async toggleAndroidCapture(): Promise<void> {
    const next = !this.autoCapture.nativeEnabled();
    await this.autoCapture.setEnabled(next);
    await this.notify(next ? 'Android notification capture enabled.' : 'Android notification capture paused.');
  }

  async testSampleCapture(): Promise<void> {
    const res = await this.autoCapture.simulateSampleCapture(this.sampleAlertText());
    if (res === 'saved') await this.notify('Captured and saved directly to Records.');
    else if (res === 'draft') await this.notify('Captured to Pending Review in Records.');
    else if (res === 'duplicate') await this.notify('Duplicate alert skipped.');
    else await this.notify('Could not parse transaction amount from alert.');
  }

  /* MongoDB Webhook key generator (commented out in Settings UI)
  async generateWebhookKey(): Promise<void> {
    try {
      await this.sync.createCaptureWebhookKey();
      await this.notify('Webhook key generated. Copy it into iOS Shortcuts.');
    } catch (err) {
      await this.notify(err instanceof Error ? err.message : 'Failed to generate key');
    }
  }
  */

  private async notify(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 2400, position: 'bottom' });
    await toast.present();
  }
}
