import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonIcon, ModalController, ToastController } from '@ionic/angular/standalone';
import { AutoCaptureService } from '../../../core/auto-capture.service';
import { FinanceStore } from '../../../core/finance.store';
import {
  DisclosurePermissionMode,
  PermissionDisclosureModalComponent
} from '../../../shared/permission-disclosure-modal.component';
import { MerchantRulesModalComponent } from '../merchant-rules-modal.component';
import { RecurringModalComponent } from '../../recurring/recurring-modal.component';

@Component({
  selector: 'app-settings-capture-section',
  standalone: true,
  imports: [CommonModule, FormsModule, IonButton, IonCheckbox, IonIcon],
  template: `
    <section class="settings-card mm-card">
      <h3><ion-icon name="sparkles-outline"></ion-icon> Auto Expense Capture &amp; Rules</h3>
      <p class="mm-muted">
        Works 100% offline with zero required permissions. Share any transaction text or UPI receipt image to Fynvo, use Scheduled Recurring / Excel &amp; CSV Import, or optionally enable Notification Capture &amp; Over-App Popup below (no SMS permissions needed).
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
      font-size: calc(13px * var(--mm-font-scale, 1));
      font-weight: 600;
      color: var(--mm-text);
      line-height: 1.35;
    }
    .capture-check-sub {
      font-size: calc(12px * var(--mm-font-scale, 1));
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
  `]
})
export class SettingsCaptureSectionComponent {
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);
  readonly store = inject(FinanceStore);
  readonly autoCapture = inject(AutoCaptureService);

  readonly sampleAlertText = signal('Paid ₹245 to Swiggy via GPay');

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

  private async notify(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 2400, position: 'bottom' });
    await toast.present();
  }
}
