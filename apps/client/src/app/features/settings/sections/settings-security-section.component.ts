import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { IonButton, IonIcon, IonToggle, ToastController } from '@ionic/angular/standalone';
import { PinService } from '../../../core/pin.service';

@Component({
  selector: 'app-settings-security-section',
  standalone: true,
  imports: [CommonModule, IonButton, IonIcon, IonToggle],
  template: `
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
  `]
})
export class SettingsSecuritySectionComponent {
  private readonly toastCtrl = inject(ToastController);
  readonly pinService = inject(PinService);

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
      nextEnabled ? 'Native Phone App Lock enabled.' : 'Native Phone App Lock disabled.'
    );
  }

  private async notify(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 2400, position: 'bottom' });
    await toast.present();
  }
}
