import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToggle,
  IonToolbar,
  ModalController,
  ToastController
} from '@ionic/angular/standalone';
import { cleanMerchantName, matchMerchantRule, MerchantRule, parseTransactionText } from '@fynvo/shared';
import { FinanceStore } from '../../core/finance.store';

@Component({
  selector: 'app-merchant-rules-modal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonButton,
    IonTitle,
    IonContent,
    IonIcon,
    IonToggle
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button (click)="close()">
            <ion-icon slot="start" name="close"></ion-icon>
            Close
          </ion-button>
        </ion-buttons>
        <ion-title>Merchant &amp; Payee Rules</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <div class="rules-wrap">
        <!-- Live Clean Formatter + Rule Tester -->
        <div class="mm-card card-box">
          <div class="card-head">
            <ion-icon name="sparkles-outline"></ion-icon>
            <strong>Test Clean Name Formatter &amp; Rules</strong>
          </div>
          <input
            type="text"
            class="mm-input"
            [ngModel]="testRawText()"
            (ngModelChange)="testRawText.set($event)"
            placeholder="Paste bank/UPI text e.g. UPI/43412/PAYTMQR28X/RAJU TEA"
          />
          @if (testRawText().trim()) {
            <div class="test-result-strip">
              <div>
                <span class="mm-muted small-text">Output Payee:</span>
                <strong> {{ testPreview().cleanName }}</strong>
              </div>
              <div class="mm-muted small-text">
                @if (testPreview().rule; as r) {
                  Matched rule: <strong>"{{ r.matchPattern }}"</strong>
                } @else {
                  Formatted automatically (no custom rule matched yet)
                }
              </div>
            </div>
          }
        </div>

        <!-- Add / Edit Rule Form -->
        <div class="mm-card card-box">
          <div class="card-head">
            <ion-icon name="add-circle-outline"></ion-icon>
            <strong>{{ editingId() ? 'Edit Rule' : 'Add Custom Payee Rule' }}</strong>
          </div>

          <div class="two-col">
            <label class="field-box">
              If text contains (case-insensitive)
              <input
                type="text"
                class="mm-input"
                [ngModel]="matchPattern()"
                (ngModelChange)="matchPattern.set($event)"
                placeholder="e.g. swiggy, paytmqr28x, raju tea"
              />
            </label>
            <label class="field-box">
              Clean Payee Name
              <input
                type="text"
                class="mm-input"
                [ngModel]="cleanName()"
                (ngModelChange)="cleanName.set($event)"
                placeholder="e.g. Swiggy, Raju Chai"
              />
            </label>
          </div>

          <div class="two-col">
            <label class="field-box">
              Auto-Category
              <select class="mm-input" [ngModel]="categoryId() ?? ''" (ngModelChange)="categoryId.set($event || null)">
                <option value="">Auto-detect category</option>
                @for (cat of store.activeCategories(); track cat.id) {
                  <option [value]="cat.id">{{ cat.name }} ({{ cat.type }})</option>
                }
              </select>
            </label>
            <label class="field-box">
              Auto-Account
              <select class="mm-input" [ngModel]="accountId() ?? ''" (ngModelChange)="accountId.set($event || null)">
                <option value="">Auto-detect account</option>
                @for (acc of store.activeAccounts(); track acc.id) {
                  <option [value]="acc.id">{{ acc.name }}</option>
                }
              </select>
            </label>
          </div>

          <label class="field-box">
            Auto-Split With (Optional — splits 50/50 or equally on capture)
            <select
              class="mm-input"
              [ngModel]="autoSplitTarget()"
              (ngModelChange)="autoSplitTarget.set($event)"
            >
              <option value="">No auto-split (Personal only)</option>
              @for (grp of store.activeSplitGroups(); track grp.id) {
                <option [value]="'group:' + grp.id">Group: {{ grp.name }} ({{ grp.memberIds.length }} members)</option>
              }
              @for (friend of store.otherSplitMembers(); track friend.id) {
                <option [value]="'member:' + friend.id">Friend: {{ friend.name }} (50/50 split)</option>
              }
            </select>
          </label>

          <div class="form-actions">
            @if (editingId()) {
              <ion-button fill="outline" size="small" (click)="resetForm()">Cancel Edit</ion-button>
            }
            <ion-button
              size="small"
              [disabled]="matchPattern().trim().length < 2 || !cleanName().trim()"
              (click)="saveRule()"
            >
              <ion-icon slot="start" name="checkmark"></ion-icon>
              {{ editingId() ? 'Update Rule' : 'Save Rule' }}
            </ion-button>
          </div>
        </div>

        <!-- Active / Learned Rules List -->
        <div class="mm-card card-box">
          <div class="list-head">
            <strong>Saved &amp; Learned Rules ({{ store.activeMerchantRules().length }})</strong>
            <span class="mm-muted small-text">Learned automatically when you edit payees/categories</span>
          </div>

          @if (store.activeMerchantRules().length === 0) {
            <div class="empty-msg mm-muted">
              No custom rules yet. Edit any auto-captured or imported record once, or add one above!
            </div>
          } @else {
            <div class="rules-list">
              @for (rule of store.activeMerchantRules(); track rule.id) {
                <div class="rule-row" [class.inactive]="!rule.isActive">
                  <div class="rule-main" (click)="editRule(rule)">
                    <div class="rule-title">
                      <span class="pattern-chip">"{{ rule.matchPattern }}"</span>
                      <span>→</span>
                      <strong>{{ rule.cleanName }}</strong>
                      @if (rule.hitCount > 0) {
                        <span class="hit-badge">{{ rule.hitCount }}×</span>
                      }
                    </div>
                    <div class="mm-muted small-text rule-meta">
                      {{ categoryLabel(rule.categoryId) }} • {{ accountLabel(rule.accountId) }}
                      @if (splitLabel(rule); as sLabel) {
                        <span class="split-pill"> • {{ sLabel }}</span>
                      }
                    </div>
                  </div>
                  <ion-toggle
                    [checked]="rule.isActive"
                    (ionChange)="toggleRule(rule, $event.detail.checked)"
                  ></ion-toggle>
                  <button type="button" class="icon-btn danger" (click)="deleteRule(rule.id)" title="Delete rule">
                    <ion-icon name="trash-outline"></ion-icon>
                  </button>
                </div>
              }
            </div>
          }
        </div>
      </div>
    </ion-content>
  `,
  styles: [`
    .rules-wrap {
      max-width: 660px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-bottom: 24px;
    }
    .card-box {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card-head {
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--mm-accent-readable);
    }
    .card-head strong {
      color: var(--mm-text);
    }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    @media (max-width: 540px) {
      .two-col { grid-template-columns: 1fr; }
    }
    .field-box {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      font-weight: 700;
      color: var(--mm-text-muted);
    }
    .mm-input {
      width: 100%;
      padding: 9px 11px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 13px;
      font-weight: 600;
    }
    .test-result-strip {
      padding: 9px 11px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, var(--mm-surface-elevated));
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 13px;
    }
    .small-text { font-size: 12px; }
    .form-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .list-head {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .empty-msg {
      font-size: 13px;
      padding: 8px 0;
    }
    .rules-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .rule-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px;
      border-radius: 12px;
      background: var(--mm-surface-elevated);
      border: 1px solid var(--mm-border);
    }
    .rule-row.inactive {
      opacity: 0.55;
    }
    .rule-main {
      flex: 1;
      min-width: 0;
      cursor: pointer;
    }
    .rule-title {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 14px;
    }
    .pattern-chip {
      font-family: monospace;
      font-size: 12px;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--mm-surface);
      border: 1px solid var(--mm-border);
    }
    .hit-badge {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--mm-income) 16%, var(--mm-surface));
      color: var(--mm-income);
    }
    .split-pill {
      color: var(--mm-accent-readable);
      font-weight: 700;
    }
    .icon-btn {
      border: none;
      background: transparent;
      padding: 6px;
      font-size: 18px;
      cursor: pointer;
      color: var(--mm-text-muted);
    }
    .icon-btn.danger {
      color: var(--mm-expense);
    }
  `]
})
export class MerchantRulesModalComponent {
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);
  readonly store = inject(FinanceStore);

  readonly testRawText = signal('UPI/43412/PAYTMQR28X/RAJU TEA');
  readonly editingId = signal<string | null>(null);
  readonly matchPattern = signal('');
  readonly cleanName = signal('');
  readonly categoryId = signal<string | null>(null);
  readonly accountId = signal<string | null>(null);
  readonly autoSplitTarget = signal('');

  readonly testPreview = computed(() => {
    const raw = this.testRawText().trim();
    const rule = matchMerchantRule(raw, this.store.activeMerchantRules());
    const extracted = parseTransactionText(raw)?.merchant || raw;
    return {
      rule,
      cleanName: rule?.cleanName || cleanMerchantName(extracted) || extracted
    };
  });

  editRule(rule: MerchantRule): void {
    this.editingId.set(rule.id);
    this.matchPattern.set(rule.matchPattern);
    this.cleanName.set(rule.cleanName);
    this.categoryId.set(rule.categoryId);
    this.accountId.set(rule.accountId);
    if (rule.autoSplitGroupId) {
      this.autoSplitTarget.set(`group:${rule.autoSplitGroupId}`);
    } else if (rule.autoSplitMemberIds && rule.autoSplitMemberIds.length > 0) {
      this.autoSplitTarget.set(`member:${rule.autoSplitMemberIds[0]}`);
    } else {
      this.autoSplitTarget.set('');
    }
  }

  resetForm(): void {
    this.editingId.set(null);
    this.matchPattern.set('');
    this.cleanName.set('');
    this.categoryId.set(null);
    this.accountId.set(null);
    this.autoSplitTarget.set('');
  }

  async saveRule(): Promise<void> {
    if (this.matchPattern().trim().length < 2 || !this.cleanName().trim()) return;
    const target = this.autoSplitTarget();
    const autoSplitGroupId = target.startsWith('group:') ? target.slice(6) : null;
    const autoSplitMemberIds = target.startsWith('member:') ? [target.slice(7)] : undefined;

    await this.store.saveMerchantRule({
      id: this.editingId() ?? undefined,
      matchPattern: this.matchPattern().trim(),
      cleanName: this.cleanName().trim(),
      categoryId: this.categoryId(),
      accountId: this.accountId(),
      autoSplitGroupId,
      autoSplitMemberIds,
      isActive: true
    });
    this.resetForm();
    const toast = await this.toastCtrl.create({
      message: 'Merchant rule saved.',
      duration: 1600,
      position: 'bottom'
    });
    await toast.present();
  }

  async toggleRule(rule: MerchantRule, active: boolean): Promise<void> {
    await this.store.saveMerchantRule({
      id: rule.id,
      matchPattern: rule.matchPattern,
      cleanName: rule.cleanName,
      categoryId: rule.categoryId,
      accountId: rule.accountId,
      autoSplitGroupId: rule.autoSplitGroupId,
      autoSplitMemberIds: rule.autoSplitMemberIds,
      isActive: active,
      hitCount: rule.hitCount
    });
  }

  async deleteRule(id: string): Promise<void> {
    await this.store.deleteMerchantRule(id);
  }

  categoryLabel(id: string | null): string {
    if (!id) return 'Auto Category';
    return this.store.activeCategories().find((c) => c.id === id)?.name ?? 'Category';
  }

  accountLabel(id: string | null): string {
    if (!id) return 'Auto Account';
    return this.store.activeAccounts().find((a) => a.id === id)?.name ?? 'Account';
  }

  splitLabel(rule: MerchantRule): string | null {
    if (rule.autoSplitGroupId) {
      const name = this.store.activeSplitGroups().find((g) => g.id === rule.autoSplitGroupId)?.name;
      return name ? `Auto-split: ${name}` : 'Auto-split Group';
    }
    if (rule.autoSplitMemberIds && rule.autoSplitMemberIds.length > 0) {
      const name = this.store.activeSplitMembers().find((m) => m.id === rule.autoSplitMemberIds![0])?.name;
      return name ? `Auto-split 50/50: ${name}` : 'Auto-split';
    }
    return null;
  }

  async close(): Promise<void> {
    await this.modalCtrl.dismiss();
  }
}
