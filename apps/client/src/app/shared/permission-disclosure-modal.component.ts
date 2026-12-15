import { CommonModule } from '@angular/common';
import { Component, inject, Input } from '@angular/core';
import { IonButton, IonIcon, ModalController } from '@ionic/angular/standalone';

export type DisclosurePermissionMode = 'notifications' | 'overlay';

@Component({
  selector: 'app-permission-disclosure-modal',
  standalone: true,
  imports: [CommonModule, IonButton, IonIcon],
  template: `
    <div class="disclosure-shell">
      <div class="disclosure-top">
        <div class="icon-halo">
          <div class="icon-circle">
            <ion-icon [name]="mode === 'notifications' ? 'notifications-outline' : 'layers-outline'"></ion-icon>
          </div>
        </div>
        <button type="button" class="close-x" (click)="decline()" aria-label="Close disclosure">
          <ion-icon name="close"></ion-icon>
        </button>
      </div>

      <div class="disclosure-body">
        <span class="disclosure-chip">
          <ion-icon name="shield-checkmark-outline"></ion-icon>
          Permission Disclosure
        </span>

        <h3>{{ mode === 'notifications' ? 'Notification Access' : 'Display Over Other Apps' }}</h3>
        <p class="lead mm-muted">
          @if (mode === 'notifications') {
            Fynvo optionally uses Android Notification Access to detect incoming payment alerts without requiring any SMS permissions.
          } @else {
            Fynvo optionally uses Display Over Other Apps so you can review or save a captured payment right away.
          }
        </p>

        <div class="points-card">
          <div class="point-row">
            <div class="point-icon">
              <ion-icon name="document-text-outline"></ion-icon>
            </div>
            <div class="point-copy">
              <strong>What is read</strong>
              @if (mode === 'notifications') {
                <span>Only incoming payment &amp; bank notification text on your device. Personal chats, social apps, and non-financial alerts are ignored.</span>
              } @else {
                <span>No screen content from other apps is recorded or captured; Fynvo only draws a compact confirmation card when an expense alert arrives.</span>
              }
            </div>
          </div>

          <div class="point-row">
            <div class="point-icon">
              <ion-icon name="sparkles-outline"></ion-icon>
            </div>
            <div class="point-copy">
              <strong>Why it is needed</strong>
              @if (mode === 'notifications') {
                <span>To pre-fill expense &amp; income drafts offline in Pending Review (or show the optional Save / Edit / Dismiss confirmation popup).</span>
              } @else {
                <span>To present an instant Save / Edit / Dismiss confirmation card above payment apps right after a transaction alert.</span>
              }
            </div>
          </div>

          <div class="point-row">
            <div class="point-icon privacy">
              <ion-icon name="lock-closed-outline"></ion-icon>
            </div>
            <div class="point-copy">
              <strong>Privacy &amp; control</strong>
              <span>All processing happens 100% offline on your device. No notification content is ever uploaded, sold, or shared off-device, and you can revoke access anytime in Settings.</span>
            </div>
          </div>
        </div>

        <div class="disclosure-actions">
          <ion-button fill="outline" class="btn-decline" (click)="decline()">
            Not Now
          </ion-button>
          <ion-button class="btn-accept" (click)="accept()">
            Accept &amp; Open Settings
          </ion-button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .disclosure-shell {
      background: var(--mm-surface);
      color: var(--mm-text);
      padding: 18px 18px 20px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      animation: mmPopIn 0.18s var(--mm-ease) both;
    }
    .disclosure-top {
      position: relative;
      display: flex;
      justify-content: center;
      align-items: center;
      padding-top: 2px;
    }
    .icon-halo {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .icon-circle {
      width: 46px;
      height: 46px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--ion-color-primary) 20%, transparent);
      color: var(--mm-accent-readable);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 22px;
    }
    .close-x {
      position: absolute;
      right: 0;
      top: 0;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text-muted);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      cursor: pointer;
    }
    .disclosure-body {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .disclosure-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      padding: 4px 10px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      color: var(--mm-accent-readable);
    }
    .disclosure-body h3 {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
      text-align: center;
    }
    .lead {
      margin: 0;
      font-size: 12.5px;
      line-height: 1.45;
      text-align: center;
    }
    .points-card {
      width: 100%;
      background: var(--mm-surface-elevated);
      border: 1px solid var(--mm-border);
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .point-row {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }
    .point-icon {
      width: 30px;
      height: 30px;
      border-radius: 9px;
      background: color-mix(in srgb, var(--ion-color-primary) 13%, transparent);
      color: var(--mm-accent-readable);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 16px;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .point-icon.privacy {
      background: color-mix(in srgb, var(--mm-income) 14%, transparent);
      color: var(--mm-income);
    }
    .point-copy {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 12px;
      line-height: 1.4;
      min-width: 0;
    }
    .point-copy strong {
      font-size: 12.5px;
      color: var(--mm-text);
    }
    .point-copy span {
      color: var(--mm-text-muted);
    }
    .disclosure-actions {
      width: 100%;
      display: grid;
      grid-template-columns: 1fr 1.35fr;
      gap: 10px;
      margin-top: 4px;
    }
    .disclosure-actions ion-button {
      margin: 0;
      --border-radius: 12px;
      font-weight: 700;
      text-transform: none;
      font-size: 13px;
    }
    .btn-decline {
      --color: var(--mm-text);
      --border-color: var(--mm-border);
    }
  `]
})
export class PermissionDisclosureModalComponent {
  private readonly modalCtrl = inject(ModalController);

  @Input() mode: DisclosurePermissionMode = 'notifications';

  async decline(): Promise<void> {
    await this.modalCtrl.dismiss(null, 'cancel');
  }

  async accept(): Promise<void> {
    await this.modalCtrl.dismiss({ accepted: true }, 'confirm');
  }
}
