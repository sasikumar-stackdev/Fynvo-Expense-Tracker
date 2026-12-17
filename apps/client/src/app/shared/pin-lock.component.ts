import { CommonModule } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular/standalone';
import { PinService } from '../core/pin.service';

@Component({
  selector: 'app-pin-lock',
  standalone: true,
  imports: [CommonModule, IonButton, IonIcon],
  template: `
    <div class="lock-overlay">
      <div class="lock-card">
        <div class="lock-icon">
          <ion-icon name="finger-print-outline"></ion-icon>
        </div>
        <h2>Fynvo is Locked</h2>
        <p class="mm-muted lock-sub">
          Protected with your phone's native Fingerprint, Face, or Screen Lock.
        </p>

        @if (error()) {
          <p class="error-text">{{ error() }}</p>
        }

        <ion-button
          expand="block"
          [disabled]="pinService.biometricPromptActive()"
          (click)="unlock()"
        >
          <ion-icon slot="start" name="lock-closed-outline"></ion-icon>
          {{ pinService.biometricPromptActive() ? 'Waiting for Verification...' : 'Unlock Fynvo' }}
        </ion-button>
      </div>
    </div>
  `,
  styles: [`
    .lock-overlay {
      position: fixed;
      inset: 0;
      z-index: 99999;
      background: var(--mm-bg);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .lock-card {
      width: 100%;
      max-width: 340px;
      background: var(--mm-surface);
      border: 1px solid var(--mm-border);
      border-radius: 22px;
      padding: 32px 22px;
      text-align: center;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.16);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .lock-icon {
      width: 68px;
      height: 68px;
      margin: 0 auto 4px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--ion-color-primary) 15%, transparent);
      color: var(--mm-accent-readable);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 34px;
    }
    h2 {
      margin: 0;
      font-size: 21px;
      font-weight: 800;
    }
    .lock-sub {
      margin: 0 0 6px;
      font-size: 13px;
      line-height: 1.45;
    }
    .error-text {
      color: var(--mm-expense);
      font-size: 13px;
      margin: 0;
    }
  `]
})
export class PinLockComponent implements OnInit {
  readonly pinService = inject(PinService);
  readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    if (
      this.pinService.appIsActive() &&
      !this.pinService.biometricPromptActive() &&
      (typeof document === 'undefined' || document.visibilityState !== 'hidden')
    ) {
      await this.unlock();
    }
  }

  async unlock(): Promise<void> {
    this.error.set(null);
    const res = await this.pinService.unlockWithDeviceSecurity();
    if (!res.authenticated && res.error) {
      this.error.set(res.error);
    }
  }
}
