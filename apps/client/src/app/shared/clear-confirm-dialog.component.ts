import { CommonModule } from '@angular/common';
import { Component, inject, Input } from '@angular/core';
import { IonButton, IonIcon, ModalController } from '@ionic/angular/standalone';

@Component({
  selector: 'app-clear-confirm-dialog',
  standalone: true,
  imports: [CommonModule, IonButton, IonIcon],
  template: `
    <div class="clear-dialog">
      <div class="dialog-top">
        <div class="danger-halo">
          <div class="danger-circle">
            <ion-icon name="trash-outline"></ion-icon>
          </div>
        </div>
        <button type="button" class="close-x" (click)="cancel()" aria-label="Close dialog">
          <ion-icon name="close"></ion-icon>
        </button>
      </div>

      <div class="dialog-body">
        <span class="scope-chip">
          <ion-icon name="calendar-outline"></ion-icon>
          {{ scopeTag }}
        </span>

        <h3>{{ title }}</h3>
        <p class="subtitle mm-muted">
          You are about to remove <strong>{{ count }}</strong>
          {{ count === 1 ? 'record' : 'records' }} from <strong>{{ scopeLabel }}</strong>.
        </p>

        <div class="impact-box">
          <div class="impact-row">
            <span class="mm-muted">Records</span>
            <strong class="mm-num">{{ count }}</strong>
          </div>
          @if (expenseFormatted) {
            <div class="impact-row">
              <span class="mm-muted">Total Expense</span>
              <strong class="mm-amount-expense">{{ expenseFormatted }}</strong>
            </div>
          }
          @if (incomeFormatted) {
            <div class="impact-row">
              <span class="mm-muted">Total Income</span>
              <strong class="mm-amount-income">{{ incomeFormatted }}</strong>
            </div>
          }
        </div>

        <p class="hint-text mm-muted">
          Balances and period summaries will recalculate automatically after clearing.
        </p>

        <div class="dialog-actions">
          <ion-button fill="outline" class="btn-cancel" (click)="cancel()">
            Cancel
          </ion-button>
          <ion-button color="danger" class="btn-confirm" (click)="confirm()">
            <ion-icon slot="start" name="trash-outline"></ion-icon>
            {{ confirmLabel }}
          </ion-button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .clear-dialog {
      background: var(--mm-surface);
      color: var(--mm-text);
      padding: 18px 18px 20px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      animation: mmPopIn 0.18s var(--mm-ease) both;
    }
    .dialog-top {
      position: relative;
      display: flex;
      justify-content: center;
      align-items: center;
      padding-top: 4px;
    }
    .danger-halo {
      width: 68px;
      height: 68px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--ion-color-danger) 12%, transparent);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .danger-circle {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--mm-expense) 20%, transparent);
      color: var(--mm-expense);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 24px;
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
    .dialog-body {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 10px;
    }
    .scope-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      padding: 4px 10px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      color: var(--mm-accent-readable);
    }
    .dialog-body h3 {
      margin: 2px 0 0;
      font-size: 19px;
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .subtitle {
      margin: 0;
      font-size: 13px;
      line-height: 1.45;
      max-width: 320px;
    }
    .subtitle strong {
      color: var(--mm-text);
    }
    .impact-box {
      width: 100%;
      background: var(--mm-surface-elevated);
      border: 1px solid var(--mm-border);
      border-radius: 14px;
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 2px;
    }
    .impact-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 13px;
    }
    .hint-text {
      margin: 0;
      font-size: 11px;
      line-height: 1.4;
    }
    .dialog-actions {
      width: 100%;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-top: 6px;
    }
    .dialog-actions ion-button {
      margin: 0;
      --border-radius: 12px;
      font-weight: 700;
      text-transform: none;
    }
    .btn-cancel {
      --color: var(--mm-text);
      --border-color: var(--mm-border);
    }
  `]
})
export class ClearConfirmDialogComponent {
  private readonly modalCtrl = inject(ModalController);

  @Input() title = 'Clear Records?';
  @Input() scopeTag = 'Period';
  @Input() scopeLabel = '';
  @Input() count = 0;
  @Input() expenseFormatted = '';
  @Input() incomeFormatted = '';
  @Input() confirmLabel = 'Clear All';

  async cancel(): Promise<void> {
    await this.modalCtrl.dismiss(null, 'cancel');
  }

  async confirm(): Promise<void> {
    await this.modalCtrl.dismiss({ confirmed: true }, 'confirm');
  }
}
