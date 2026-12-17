import { CommonModule } from '@angular/common';
import { Component, inject, Input } from '@angular/core';
import { TransactionType } from '@fynvo/shared';
import { IonButton, IonIcon, ModalController } from '@ionic/angular/standalone';

@Component({
  selector: 'app-duplicate-receipt-dialog',
  standalone: true,
  imports: [CommonModule, IonButton, IonIcon],
  template: `
    <div class="dup-dialog">
      <div class="dialog-top">
        <div class="status-halo">
          <div class="status-circle">
            <ion-icon name="checkmark-done-outline"></ion-icon>
          </div>
        </div>
        <button type="button" class="close-x" (click)="keepExisting()" aria-label="Close dialog">
          <ion-icon name="close"></ion-icon>
        </button>
      </div>

      <div class="dialog-body">
        <span class="scope-chip">
          <ion-icon name="receipt-outline"></ion-icon>
          {{ locationLabel }}
        </span>

        <h3>Already Recorded</h3>
        <p class="subtitle mm-muted">
          This receipt matches an existing active entry, so Fynvo skipped creating a duplicate.
        </p>

        <div class="match-card">
          <div class="match-hero">
            <span
              class="match-amount mm-num"
              [class.mm-amount-expense]="txType === 'expense'"
              [class.mm-amount-income]="txType === 'income'"
            >
              {{ amountFormatted }}
            </span>
            @if (externalRef) {
              <span class="ref-pill">#{{ externalRef }}</span>
            }
          </div>

          <div class="match-details">
            <div class="detail-row">
              <span class="detail-label mm-muted">Payee / Note</span>
              <strong class="detail-val">{{ matchedNote || 'Transaction' }}</strong>
            </div>
            @if (accountLabel || categoryLabel) {
              <div class="detail-row">
                <span class="detail-label mm-muted">Account</span>
                <span class="detail-val">
                  {{ accountLabel || 'Account' }}
                  @if (categoryLabel) {
                    <span class="dot-sep">•</span>
                    {{ categoryLabel }}
                  }
                </span>
              </div>
            }
            @if (dateFormatted) {
              <div class="detail-row">
                <span class="detail-label mm-muted">Date</span>
                <span class="detail-val">{{ dateFormatted }}</span>
              </div>
            }
          </div>
        </div>

        <div class="delete-tip">
          <ion-icon name="shield-checkmark-outline"></ion-icon>
          <span>If you delete this entry from Records, re-scanning the receipt will capture it again automatically.</span>
        </div>

        <div class="dialog-actions">
          <ion-button fill="outline" class="btn-keep" (click)="keepExisting()">
            Keep Existing
          </ion-button>
          <ion-button color="primary" class="btn-add" (click)="addAnyway()">
            <ion-icon slot="start" name="add-circle-outline"></ion-icon>
            Add Anyway
          </ion-button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .dup-dialog {
      background: var(--mm-surface);
      color: var(--mm-text);
      padding: 20px 18px 20px;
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
      padding-top: 2px;
    }
    .status-halo {
      width: 66px;
      height: 66px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--ion-color-primary) 13%, transparent);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .status-circle {
      width: 46px;
      height: 46px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--ion-color-primary) 20%, transparent);
      color: var(--mm-accent-readable);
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
      margin: 0;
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
    .match-card {
      width: 100%;
      background: var(--mm-surface-elevated);
      border: 1px solid var(--mm-border);
      border-radius: 16px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      text-align: left;
    }
    .match-hero {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 8px;
      border-bottom: 1px dashed var(--mm-border);
    }
    .match-amount {
      font-size: 22px;
      font-weight: 800;
      line-height: 1.1;
    }
    .ref-pill {
      font-family: var(--mm-font-mono, monospace);
      font-size: 10.5px;
      font-weight: 600;
      color: var(--mm-text-muted);
      background: var(--mm-surface);
      border: 1px solid var(--mm-border);
      border-radius: 999px;
      padding: 3px 8px;
      max-width: 155px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .match-details {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .detail-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      font-size: 12.5px;
    }
    .detail-label {
      flex-shrink: 0;
      font-size: 11.5px;
      font-weight: 600;
    }
    .detail-val {
      color: var(--mm-text);
      text-align: right;
      word-break: break-word;
    }
    .dot-sep {
      margin: 0 4px;
      color: var(--mm-text-muted);
    }
    .delete-tip {
      width: 100%;
      display: flex;
      align-items: flex-start;
      gap: 8px;
      text-align: left;
      padding: 9px 11px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--ion-color-primary) 7%, var(--mm-surface-elevated));
      border: 1px solid color-mix(in srgb, var(--ion-color-primary) 18%, var(--mm-border));
      color: var(--mm-text-muted);
      font-size: 11.5px;
      line-height: 1.4;
    }
    .delete-tip ion-icon {
      flex-shrink: 0;
      margin-top: 2px;
      font-size: 15px;
      color: var(--mm-accent-readable);
    }
    .dialog-actions {
      width: 100%;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-top: 4px;
    }
    .dialog-actions ion-button {
      margin: 0;
      --border-radius: 12px;
      font-weight: 700;
      text-transform: none;
    }
    .btn-keep {
      --color: var(--mm-text);
      --border-color: var(--mm-border);
    }
  `]
})
export class DuplicateReceiptDialogComponent {
  private readonly modalCtrl = inject(ModalController);

  @Input() txType: TransactionType = 'expense';
  @Input() amountFormatted = '';
  @Input() matchedNote = '';
  @Input() accountLabel = '';
  @Input() categoryLabel = '';
  @Input() dateFormatted = '';
  @Input() externalRef = '';
  @Input() locationLabel = 'In Active Records';

  async keepExisting(): Promise<void> {
    await this.modalCtrl.dismiss(null, 'cancel');
  }

  async addAnyway(): Promise<void> {
    await this.modalCtrl.dismiss({ addAnyway: true }, 'add-anyway');
  }
}
