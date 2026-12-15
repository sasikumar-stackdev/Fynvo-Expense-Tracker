import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonIcon,
  IonMenuButton,
  IonModal,
  IonTitle,
  IonToolbar,
  ModalController
} from '@ionic/angular/standalone';
import {
  AccountKind,
  getCreditCardCycleBounds,
  minorToMajor,
  parseMajorToMinor
} from '@fynvo/shared';
import { AccountWithBalance, FinanceStore } from '../../core/finance.store';
import { ACCOUNT_ICON_CHOICES } from '../../core/icons';
import { TransactionModalComponent } from '../transaction-modal/transaction-modal.component';

const ACCOUNT_COLORS = ['#2e7d32', '#1976d2', '#6a1b9a', '#ef6c00', '#00897b', '#c62828', '#455a64'];

@Component({
  selector: 'app-accounts-page',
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
    IonModal,
    IonCheckbox
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-menu-button class="mm-mobile-only"></ion-menu-button>
        </ion-buttons>
        <ion-title>Accounts &amp; Cards</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="openTransfer()">
            <ion-icon slot="start" name="swap-horizontal-outline"></ion-icon>
            Transfer
          </ion-button>
          <ion-button (click)="openForm()">
            <ion-icon slot="start" name="add"></ion-icon>
            Add
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page-wrap">
        <!-- Top Portfolio Summary -->
        <div class="portfolio-hero mm-card">
          <div class="portfolio-main">
            <div>
              <span class="hero-eyebrow">Total Net Balance</span>
              <h2 class="mm-num">{{ store.formatMoney(store.totalNetWorthMinor()) }}</h2>
            </div>
            <ion-button size="small" fill="outline" (click)="openTransfer()">
              <ion-icon slot="start" name="swap-horizontal-outline"></ion-icon>
              Transfer / Pay Bill
            </ion-button>
          </div>

          <div class="portfolio-metrics">
            <div class="metric-tile">
              <span class="mm-muted">Cash &amp; Banks</span>
              <strong class="mm-num mm-amount-income">{{ store.formatMoney(standardTotalMinor()) }}</strong>
            </div>
            @if (store.creditCardAccounts().length > 0) {
              <div class="metric-tile">
                <span class="mm-muted">Credit Card Debt</span>
                <strong class="mm-num mm-amount-expense">{{ store.formatMoney(store.totalCreditDebtMinor()) }}</strong>
              </div>
              <div class="metric-tile">
                <span class="mm-muted">Overall Utilization</span>
                <strong
                  class="mm-num"
                  [class.mm-amount-income]="overallUtilizationPct() <= 30"
                  [class.warn-text]="overallUtilizationPct() > 30 && overallUtilizationPct() < 75"
                  [class.mm-amount-expense]="overallUtilizationPct() >= 75"
                >
                  {{ overallUtilizationPct().toFixed(1) }}%
                </strong>
              </div>
            } @else {
              <div class="metric-tile">
                <span class="mm-muted">Active Accounts</span>
                <strong class="mm-num">{{ store.activeAccounts().length }}</strong>
              </div>
            }
          </div>
        </div>

        <!-- Credit Card Utilization / Due Alerts -->
        @if (store.creditCardAlerts().length > 0) {
          <div class="cc-alerts-stack">
            @for (card of store.creditCardAlerts(); track card.id) {
              @let cc = card.creditCardSummary!;
              <div
                class="cc-alert-bar mm-card"
                [class.alert-critical]="cc.isOverdue || cc.utilizationLevel === 'critical'"
              >
                <div class="alert-icon">
                  <ion-icon name="alert-circle-outline"></ion-icon>
                </div>
                <div class="alert-copy">
                  <strong>{{ card.name }}</strong>
                  <span>
                    @if (cc.isOverdue) {
                      Statement {{ store.formatMoney(cc.billedDueMinor) }} is overdue ({{ cc.cycle.dueDateLabel }}).
                    } @else if (cc.isDueSoon) {
                      Statement {{ store.formatMoney(cc.billedDueMinor) }} due {{ cc.daysUntilDue === 0 ? 'today' : 'in ' + cc.daysUntilDue + 'd' }} ({{ cc.cycle.dueDateLabel }}).
                    }
                    @if (cc.overThirtyPercent) {
                      Utilization at {{ cc.utilizationPercent }}% (keep below 30% for healthy credit).
                    }
                  </span>
                </div>
                @if (cc.billedDueMinor > 0 || cc.outstandingMinor > 0) {
                  <ion-button size="small" color="primary" (click)="openPayCardBill(card)">
                    Pay Bill
                  </ion-button>
                }
              </div>
            }
          </div>
        }

        <!-- View Filter Pills -->
        @if (store.creditCardAccounts().length > 0) {
          <div class="pill-filter-bar">
            <button
              type="button"
              class="filter-pill"
              [class.active]="viewFilter() === 'all'"
              (click)="viewFilter.set('all')"
            >
              All ({{ store.accountsWithBalances().length }})
            </button>
            <button
              type="button"
              class="filter-pill"
              [class.active]="viewFilter() === 'cards'"
              (click)="viewFilter.set('cards')"
            >
              Credit Cards ({{ store.creditCardAccounts().length }})
            </button>
            <button
              type="button"
              class="filter-pill"
              [class.active]="viewFilter() === 'banks'"
              (click)="viewFilter.set('banks')"
            >
              Banks &amp; Cash ({{ store.standardAccounts().length }})
            </button>
          </div>
        } @else {
          <div class="cc-promo mm-card">
            <div class="cc-promo-icon">
              <ion-icon name="card-outline"></ion-icon>
            </div>
            <div class="cc-promo-copy">
              <strong>Track Credit Card Cycles &amp; 30% Utilization</strong>
              <span class="mm-muted">Set limit, statement closing date &amp; due date to separate billed vs unbilled spend automatically.</span>
            </div>
            <ion-button size="small" fill="outline" (click)="openNewCreditCard()">
              + Credit Card
            </ion-button>
          </div>
        }

        <!-- Credit Cards Section -->
        @if (visibleCreditCards().length > 0) {
          <section class="section-block">
            <div class="section-head">
              <h4>Credit Cards ({{ visibleCreditCards().length }})</h4>
              <span class="mm-muted">30% optimal limit marked</span>
            </div>

            <div class="cc-grid">
              @for (card of visibleCreditCards(); track card.id) {
                @let cc = card.creditCardSummary!;
                <div class="cc-card mm-card">
                  <div class="cc-banner" [style.--cc-accent]="card.color">
                    <div class="cc-title-row">
                      <div class="cc-chip-badge" [style.background]="card.color">
                        <ion-icon [name]="card.icon"></ion-icon>
                      </div>
                      <div class="cc-title-meta">
                        <div class="cc-name-line">
                          <h3>{{ card.name }}</h3>
                          <span
                            class="util-badge mm-num"
                            [class.util-ok]="cc.utilizationLevel === 'healthy' || cc.utilizationLevel === 'elevated'"
                            [class.util-high]="cc.utilizationLevel === 'high'"
                            [class.util-crit]="cc.utilizationLevel === 'critical'"
                          >
                            {{ cc.utilizationPercent }}% used
                          </span>
                        </div>
                        <span class="cycle-caption mm-muted">
                          <ion-icon name="calendar-outline"></ion-icon>
                          Cycle: {{ cc.cycle.cycleLabel }} &middot; Due {{ cc.cycle.dueDateLabel }}
                        </span>
                      </div>
                      <button
                        type="button"
                        class="icon-ghost-btn"
                        (click)="openForm(card)"
                        aria-label="Edit credit card"
                      >
                        <ion-icon name="create-outline"></ion-icon>
                      </button>
                    </div>
                  </div>

                  <div class="cc-figures-grid">
                    <div class="cc-stat">
                      <span class="cc-stat-lbl">Billed Due</span>
                      <strong
                        class="mm-num cc-stat-val"
                        [class.mm-amount-expense]="cc.billedDueMinor > 0"
                        [class.mm-amount-income]="cc.billedDueMinor === 0"
                      >
                        {{ cc.billedDueMinor > 0 ? store.formatMoney(cc.billedDueMinor) : 'Paid ✓' }}
                      </strong>
                      <span class="cc-sub-tag mm-muted">
                        @if (cc.isOverdue) {
                          <span class="mm-amount-expense">Overdue</span>
                        } @else if (cc.isDueSoon) {
                          <span class="warn-text">Due {{ cc.daysUntilDue === 0 ? 'today' : 'in ' + cc.daysUntilDue + 'd' }}</span>
                        } @else if (cc.billedDueMinor > 0) {
                          Due {{ cc.cycle.dueDateLabel }}
                        } @else {
                          Cleared
                        }
                      </span>
                    </div>

                    <div class="cc-stat">
                      <span class="cc-stat-lbl">Unbilled Spend</span>
                      <strong class="mm-num cc-stat-val">{{ store.formatMoney(cc.unbilledSpendMinor) }}</strong>
                      <span class="cc-sub-tag mm-muted">Current cycle</span>
                    </div>

                    <div class="cc-stat">
                      <span class="cc-stat-lbl">Available Limit</span>
                      <strong class="mm-num cc-stat-val mm-amount-income">
                        {{ cc.creditLimitMinor > 0 ? store.formatMoney(cc.availableCreditMinor) : '—' }}
                      </strong>
                      <span class="cc-sub-tag mm-muted">
                        of {{ cc.creditLimitMinor > 0 ? store.formatMoney(cc.creditLimitMinor) : 'No limit' }}
                      </span>
                    </div>
                  </div>

                  @if (cc.creditLimitMinor > 0) {
                    <div class="util-bar-wrap">
                      <div class="util-track">
                        <div
                          class="util-seg-billed"
                          [style.width.%]="billedPct(cc.billedDueMinor, cc.creditLimitMinor)"
                        ></div>
                        <div
                          class="util-seg-unbilled"
                          [style.width.%]="unbilledPct(cc.billedDueMinor, cc.unbilledSpendMinor, cc.creditLimitMinor)"
                        ></div>
                        <div class="util-threshold-mark" title="30% recommended utilization limit"></div>
                      </div>
                      <div class="util-legend">
                        <span class="legend-item">
                          <span class="legend-dot dot-billed"></span>Billed
                        </span>
                        <span class="legend-item">
                          <span class="legend-dot dot-unbilled"></span>Unbilled
                        </span>
                        <span class="mm-muted mm-num" style="margin-left: auto;">
                          Total Owed: <strong>{{ store.formatMoney(cc.outstandingMinor) }}</strong>
                        </span>
                      </div>
                    </div>
                  }

                  <div class="cc-footer-actions">
                    <button
                      type="button"
                      class="cc-pay-btn"
                      [disabled]="cc.outstandingMinor <= 0"
                      (click)="openPayCardBill(card)"
                    >
                      <ion-icon name="flash-outline"></ion-icon>
                      <span>{{ cc.billedDueMinor > 0 ? 'Pay Billed Due' : 'Pay Card Bill' }}</span>
                    </button>
                    <button
                      type="button"
                      class="cc-records-btn"
                      (click)="filterRecordsByAccount(card)"
                    >
                      View Records ({{ card.transactionCount }})
                    </button>
                  </div>
                </div>
              }
            </div>
          </section>
        }

        <!-- Banks, Cash & Wallets Section -->
        @if (visibleStandardAccounts().length > 0) {
          <section class="section-block">
            <div class="section-head">
              <h4>Banks, Cash &amp; Wallets ({{ visibleStandardAccounts().length }})</h4>
            </div>

            <div class="accounts-grid">
              @for (acc of visibleStandardAccounts(); track acc.id) {
                <div class="account-card mm-card mm-card-interactive">
                  <div class="acc-top">
                    <div class="acc-icon" [style.background]="acc.color">
                      <ion-icon [name]="acc.icon"></ion-icon>
                    </div>
                    <div class="acc-info">
                      <h3>{{ acc.name }}</h3>
                      <span class="mm-muted">{{ acc.transactionCount }} records</span>
                    </div>
                    <div class="acc-actions">
                      <button type="button" class="icon-ghost-btn" (click)="openForm(acc)" aria-label="Edit account">
                        <ion-icon name="create-outline"></ion-icon>
                      </button>
                      @if (store.activeAccounts().length > 1) {
                        <button type="button" class="icon-ghost-btn danger" (click)="removeAccount(acc)" aria-label="Delete account">
                          <ion-icon name="trash-outline"></ion-icon>
                        </button>
                      }
                    </div>
                  </div>

                  <div class="acc-balance-row">
                    <span class="mm-muted">Current Balance</span>
                    <span
                      class="acc-balance mm-num"
                      [class.mm-amount-income]="acc.balanceMinor >= 0"
                      [class.mm-amount-expense]="acc.balanceMinor < 0"
                    >
                      {{ store.formatMoney(acc.balanceMinor) }}
                    </span>
                  </div>

                  <div class="acc-footer">
                    <span class="mm-muted">Initial: {{ store.formatMoney(acc.initialBalanceMinor) }}</span>
                    <ion-button fill="clear" size="small" (click)="filterRecordsByAccount(acc)">
                      View Records
                    </ion-button>
                  </div>
                </div>
              }
            </div>
          </section>
        }
      </div>

      <!-- Add / Edit Account Modal -->
      <ion-modal [isOpen]="formOpen()" (didDismiss)="formOpen.set(false)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start">
                <ion-button (click)="formOpen.set(false)">Cancel</ion-button>
              </ion-buttons>
              <ion-title>{{ editingId() ? 'Edit Account' : 'New Account' }}</ion-title>
              <ion-buttons slot="end">
                <ion-button strong="true" (click)="saveForm()" [disabled]="!nameInput().trim()">Save</ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <div class="form-stack">
              <div class="field-card mm-card">
                <span class="field-label">Account Type</span>
                <div class="kind-switch">
                  @for (opt of accountKindOptions; track opt.kind) {
                    <button
                      type="button"
                      class="kind-pill"
                      [class.active]="accountKindInput() === opt.kind"
                      (click)="onKindSelect(opt.kind)"
                    >
                      <ion-icon [name]="opt.icon"></ion-icon>
                      <span>{{ opt.label }}</span>
                    </button>
                  }
                </div>

                <label class="field-label">Account Name
                  <input
                    type="text"
                    class="mm-input"
                    [ngModel]="nameInput()"
                    (ngModelChange)="nameInput.set($event)"
                    [placeholder]="accountKindInput() === 'credit_card' ? 'e.g. HDFC Regalia, ICICI Amazon Pay' : 'e.g. HDFC Bank, UPI Wallet'"
                  />
                </label>

                <label class="field-label">
                  {{ accountKindInput() === 'credit_card' ? 'Initial Balance (' + store.settings().currencySymbol + ', negative if existing debt)' : 'Initial Balance (' + store.settings().currencySymbol + ')' }}
                  <input type="number" step="0.01" class="mm-input" [ngModel]="initialBalanceInput()" (ngModelChange)="initialBalanceInput.set($event)" />
                </label>

                <div class="check-row">
                  <ion-checkbox [checked]="includeInTotalInput()" (ionChange)="includeInTotalInput.set($event.detail.checked)">
                    Include in Total Net Balance
                  </ion-checkbox>
                </div>
              </div>

              @if (accountKindInput() === 'credit_card') {
                <div class="field-card mm-card">
                  <span class="field-label">Credit Card Cycle &amp; Limit</span>
                  <label class="field-label">Credit Limit ({{ store.settings().currencySymbol }})
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      class="mm-input"
                      placeholder="e.g. 100000"
                      [ngModel]="creditLimitInput()"
                      (ngModelChange)="creditLimitInput.set($event)"
                    />
                  </label>

                  <div class="two-col">
                    <label class="field-label">Statement Day (1–28)
                      <input
                        type="number"
                        min="1"
                        max="28"
                        class="mm-input"
                        [ngModel]="statementDayInput()"
                        (ngModelChange)="statementDayInput.set($event)"
                      />
                    </label>
                    <label class="field-label">Payment Due Day (1–28)
                      <input
                        type="number"
                        min="1"
                        max="28"
                        class="mm-input"
                        [ngModel]="dueDayInput()"
                        (ngModelChange)="dueDayInput.set($event)"
                      />
                    </label>
                  </div>

                  <div class="cycle-preview-pill">
                    <ion-icon name="calendar-outline"></ion-icon>
                    <span>
                      Current cycle: {{ previewCycleLabel().cycleLabel }} &middot; Due: {{ previewCycleLabel().dueDateLabel }}
                    </span>
                  </div>
                </div>
              }

              <div class="field-card mm-card">
                <span class="field-label">Icon</span>
                <div class="icon-picker">
                  @for (ic of iconChoices; track ic) {
                    <button type="button" class="icon-choice" [class.selected]="iconInput() === ic" (click)="iconInput.set(ic)">
                      <ion-icon [name]="ic"></ion-icon>
                    </button>
                  }
                </div>

                <span class="field-label">Color</span>
                <div class="picker-row">
                  @for (col of colorChoices; track col) {
                    <button
                      type="button"
                      class="color-choice"
                      [style.background]="col"
                      [class.selected]="colorInput() === col"
                      (click)="colorInput.set(col)"
                    ></button>
                  }
                </div>
              </div>
            </div>
          </ion-content>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
  styles: [`
    .page-wrap {
      max-width: 1080px;
      margin: 0 auto;
      padding: clamp(12px, 2vw, 18px) clamp(10px, 2.2vw, 18px) 36px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .portfolio-hero {
      padding: 16px 18px;
      border-radius: 18px;
      background:
        radial-gradient(circle at top right, color-mix(in srgb, var(--ion-color-primary) 13%, transparent), transparent 60%),
        var(--mm-surface);
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .portfolio-main {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
    }
    .hero-eyebrow {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--mm-text-muted);
    }
    .portfolio-main h2 {
      margin: 4px 0 0;
      font-size: 26px;
      font-weight: 800;
    }
    .portfolio-metrics {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 135px), 1fr));
      gap: 10px;
      border-top: 1px solid var(--mm-border);
      padding-top: 12px;
    }
    .metric-tile {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .metric-tile span {
      font-size: 11px;
      font-weight: 600;
    }
    .metric-tile strong {
      font-size: 16px;
      font-weight: 800;
    }
    .warn-text {
      color: #b45309;
    }
    :host-context(.ion-palette-dark) .warn-text {
      color: #fbbf24;
    }
    .cc-alerts-stack {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cc-alert-bar {
      padding: 10px 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      border-color: rgba(217, 119, 6, 0.45);
      background: color-mix(in srgb, #f59e0b 9%, var(--mm-surface));
    }
    .cc-alert-bar.alert-critical {
      border-color: color-mix(in srgb, var(--mm-expense) 48%, var(--mm-border));
      background: color-mix(in srgb, var(--mm-expense) 9%, var(--mm-surface));
    }
    .alert-icon {
      width: 32px;
      height: 32px;
      border-radius: 10px;
      background: rgba(217, 119, 6, 0.18);
      color: #b45309;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      flex-shrink: 0;
    }
    .cc-alert-bar.alert-critical .alert-icon {
      background: color-mix(in srgb, var(--mm-expense) 18%, transparent);
      color: var(--mm-expense);
    }
    :host-context(.ion-palette-dark) .cc-alert-bar .alert-icon {
      color: #fbbf24;
    }
    :host-context(.ion-palette-dark) .cc-alert-bar.alert-critical .alert-icon {
      color: var(--mm-expense);
    }
    .alert-copy {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 1px;
      font-size: 13px;
    }
    .alert-copy span {
      font-size: 12px;
      color: var(--mm-text-muted);
    }
    .pill-filter-bar {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .filter-pill {
      padding: 7px 14px;
      border-radius: 999px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text-muted);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .filter-pill.active {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 13%, var(--mm-surface));
      color: var(--mm-accent-readable);
    }
    .cc-promo {
      padding: 12px 14px;
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      background: color-mix(in srgb, var(--ion-color-secondary) 7%, var(--mm-surface));
      border-color: color-mix(in srgb, var(--ion-color-secondary) 24%, var(--mm-border));
    }
    .cc-promo-icon {
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: color-mix(in srgb, var(--ion-color-secondary) 16%, transparent);
      color: var(--ion-color-secondary);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      flex-shrink: 0;
    }
    :host-context(.ion-palette-dark) .cc-promo-icon {
      color: #818cf8;
    }
    .cc-promo-copy {
      flex: 1;
      min-width: 190px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 13px;
    }
    .cc-promo-copy span {
      font-size: 12px;
    }
    .section-block {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .section-head h4 {
      margin: 0;
      font-size: 13px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--mm-text-muted);
    }
    .section-head span {
      font-size: 11px;
    }
    .cc-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
      gap: 12px;
    }
    .cc-card {
      border-radius: 18px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .cc-banner {
      padding: 14px;
      background: linear-gradient(
        135deg,
        color-mix(in srgb, var(--cc-accent, #1976d2) 14%, var(--mm-surface)) 0%,
        var(--mm-surface) 100%
      );
      border-bottom: 1px solid var(--mm-border);
    }
    .cc-title-row {
      display: flex;
      align-items: center;
      gap: 11px;
    }
    .cc-chip-badge {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      flex-shrink: 0;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.14);
    }
    .cc-title-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .cc-name-line {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .cc-name-line h3 {
      margin: 0;
      font-size: 16px;
      font-weight: 800;
    }
    .util-badge {
      font-size: 11px;
      font-weight: 800;
      padding: 2px 8px;
      border-radius: 999px;
    }
    .util-ok {
      background: color-mix(in srgb, var(--mm-income) 15%, transparent);
      color: var(--mm-income);
    }
    .util-high {
      background: rgba(217, 119, 6, 0.16);
      color: #b45309;
    }
    :host-context(.ion-palette-dark) .util-high {
      color: #fbbf24;
    }
    .util-crit {
      background: color-mix(in srgb, var(--mm-expense) 16%, transparent);
      color: var(--mm-expense);
    }
    .cycle-caption {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
    }
    .cc-figures-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      padding: 13px 14px 8px;
    }
    .cc-stat {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .cc-stat-lbl {
      font-size: 11px;
      font-weight: 600;
      color: var(--mm-text-muted);
    }
    .cc-stat-val {
      font-size: 15px;
      font-weight: 800;
    }
    .cc-sub-tag {
      font-size: 11px;
    }
    .util-bar-wrap {
      padding: 4px 14px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .util-track {
      position: relative;
      height: 10px;
      border-radius: 999px;
      background: var(--mm-bg);
      display: flex;
      overflow: hidden;
    }
    .util-seg-billed {
      height: 100%;
      background: var(--mm-expense);
      transition: width 0.35s var(--mm-ease);
    }
    .util-seg-unbilled {
      height: 100%;
      background: #f59e0b;
      transition: width 0.35s var(--mm-ease);
    }
    .util-threshold-mark {
      position: absolute;
      left: 30%;
      top: 0;
      bottom: 0;
      width: 2px;
      background: var(--mm-text);
      opacity: 0.45;
      z-index: 2;
    }
    .util-legend {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 11px;
    }
    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: var(--mm-text-muted);
      font-weight: 600;
    }
    .legend-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
    }
    .dot-billed { background: var(--mm-expense); }
    .dot-unbilled { background: #f59e0b; }
    .cc-footer-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      padding: 0 14px 14px;
    }
    .cc-pay-btn,
    .cc-records-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 9px 10px;
      border-radius: 11px;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .cc-pay-btn {
      border: 1px solid color-mix(in srgb, var(--ion-color-primary) 38%, transparent);
      background: color-mix(in srgb, var(--ion-color-primary) 14%, var(--mm-surface));
      color: var(--mm-accent-readable);
    }
    .cc-pay-btn:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .cc-records-btn {
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
    }
    .icon-ghost-btn {
      width: 30px;
      height: 30px;
      border-radius: 9px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .icon-ghost-btn.danger {
      color: var(--mm-expense);
    }
    .accounts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 285px), 1fr));
      gap: 12px;
    }
    .account-card {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .acc-top {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .acc-icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
    }
    .acc-info {
      flex: 1;
      min-width: 0;
    }
    .acc-info h3 {
      margin: 0;
      font-size: 15.5px;
      font-weight: 700;
    }
    .acc-info span {
      font-size: 12px;
    }
    .acc-actions {
      display: flex;
      gap: 6px;
    }
    .acc-balance-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 8px 0;
      border-top: 1px solid var(--mm-border);
      border-bottom: 1px solid var(--mm-border);
      font-size: 13px;
    }
    .acc-balance {
      font-size: 19px;
      font-weight: 800;
    }
    .acc-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
    }
    .form-stack {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .field-card {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .field-label {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 13px;
      font-weight: 700;
      color: var(--mm-text-muted);
    }
    .kind-switch {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .kind-pill {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 9px 6px;
      border-radius: 11px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text-muted);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .kind-pill.active {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 13%, var(--mm-surface));
      color: var(--mm-accent-readable);
    }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .cycle-preview-pill {
      display: flex;
      align-items: center;
      gap: 7px;
      padding: 8px 10px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--ion-color-primary) 10%, var(--mm-surface-elevated));
      color: var(--mm-accent-readable);
      font-size: 12px;
      font-weight: 700;
    }
    .mm-input {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 15px;
    }
    .icon-picker {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      max-height: 180px;
      overflow-y: auto;
      padding: 8px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
    }
    .picker-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .icon-choice {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text);
      font-size: 20px;
      cursor: pointer;
    }
    .icon-choice.selected {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 16%, transparent);
      color: var(--mm-accent-readable);
    }
    .color-choice {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      border: 3px solid transparent;
      cursor: pointer;
    }
    .color-choice.selected {
      border-color: var(--mm-text);
    }
  `]
})
export class AccountsPage {
  private readonly modalCtrl = inject(ModalController);
  private readonly router = inject(Router);
  readonly store = inject(FinanceStore);

  readonly iconChoices = ACCOUNT_ICON_CHOICES;
  readonly colorChoices = ACCOUNT_COLORS;
  readonly accountKindOptions: ReadonlyArray<{ kind: AccountKind; label: string; icon: string }> = [
    { kind: 'bank', label: 'Bank / UPI', icon: 'wallet-outline' },
    { kind: 'cash', label: 'Cash', icon: 'cash-outline' },
    { kind: 'credit_card', label: 'Credit Card', icon: 'card-outline' }
  ];

  readonly viewFilter = signal<'all' | 'cards' | 'banks'>('all');

  readonly formOpen = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly accountKindInput = signal<AccountKind>('bank');
  readonly nameInput = signal('');
  readonly initialBalanceInput = signal<number>(0);
  readonly includeInTotalInput = signal(true);
  readonly creditLimitInput = signal<number>(100000);
  readonly statementDayInput = signal<number>(15);
  readonly dueDayInput = signal<number>(5);
  readonly iconInput = signal(ACCOUNT_ICON_CHOICES[0]);
  readonly colorInput = signal(ACCOUNT_COLORS[0]);

  readonly standardTotalMinor = computed(() =>
    this.store.standardAccounts()
      .filter((a) => a.includeInTotal)
      .reduce((sum, a) => sum + a.balanceMinor, 0)
  );

  readonly overallUtilizationPct = computed(() => {
    const limit = this.store.totalCreditLimitMinor();
    if (limit <= 0) return 0;
    return Math.round((this.store.totalCreditDebtMinor() / limit) * 1000) / 10;
  });

  readonly visibleCreditCards = computed(() => {
    if (this.viewFilter() === 'banks') return [];
    return this.store.creditCardAccounts();
  });

  readonly visibleStandardAccounts = computed(() => {
    if (this.viewFilter() === 'cards') return [];
    return this.store.standardAccounts();
  });

  readonly previewCycleLabel = computed(() =>
    getCreditCardCycleBounds(this.statementDayInput(), this.dueDayInput(), new Date())
  );

  billedPct(billedMinor: number, limitMinor: number): number {
    if (limitMinor <= 0) return 0;
    return Math.min(100, Math.max(0, (billedMinor / limitMinor) * 100));
  }

  unbilledPct(billedMinor: number, unbilledMinor: number, limitMinor: number): number {
    if (limitMinor <= 0) return 0;
    const billedShare = Math.min(100, Math.max(0, (billedMinor / limitMinor) * 100));
    const unbilledShare = Math.max(0, (unbilledMinor / limitMinor) * 100);
    return Math.min(100 - billedShare, unbilledShare);
  }

  onKindSelect(kind: AccountKind): void {
    this.accountKindInput.set(kind);
    if (!this.editingId()) {
      if (kind === 'credit_card') {
        this.iconInput.set('card-outline');
        this.colorInput.set('#1976d2');
      } else if (kind === 'cash') {
        this.iconInput.set('cash-outline');
        this.colorInput.set('#2e7d32');
      } else {
        this.iconInput.set('wallet-outline');
      }
    }
  }

  openNewCreditCard(): void {
    this.openForm();
    this.onKindSelect('credit_card');
  }

  openForm(acc?: AccountWithBalance): void {
    const dec = this.store.settings().decimalPlaces;
    if (acc) {
      this.editingId.set(acc.id);
      const inferredKind: AccountKind =
        acc.accountKind ?? ((acc.creditLimitMinor ?? 0) > 0 ? 'credit_card' : 'bank');
      this.accountKindInput.set(inferredKind === 'wallet' ? 'bank' : inferredKind);
      this.nameInput.set(acc.name);
      this.initialBalanceInput.set(minorToMajor(acc.initialBalanceMinor, dec));
      this.includeInTotalInput.set(acc.includeInTotal);
      this.creditLimitInput.set(acc.creditLimitMinor ? minorToMajor(acc.creditLimitMinor, dec) : 100000);
      this.statementDayInput.set(acc.statementDay ?? 15);
      this.dueDayInput.set(acc.dueDay ?? 5);
      this.iconInput.set(acc.icon);
      this.colorInput.set(acc.color);
    } else {
      this.editingId.set(null);
      this.accountKindInput.set('bank');
      this.nameInput.set('');
      this.initialBalanceInput.set(0);
      this.includeInTotalInput.set(true);
      this.creditLimitInput.set(100000);
      this.statementDayInput.set(15);
      this.dueDayInput.set(5);
      this.iconInput.set(ACCOUNT_ICON_CHOICES[0]);
      this.colorInput.set(ACCOUNT_COLORS[0]);
    }
    this.formOpen.set(true);
  }

  async saveForm(): Promise<void> {
    if (!this.nameInput().trim()) return;
    const dec = this.store.settings().decimalPlaces;
    const kind = this.accountKindInput();
    await this.store.saveAccount({
      id: this.editingId() ?? undefined,
      name: this.nameInput(),
      icon: this.iconInput(),
      color: this.colorInput(),
      initialBalanceMinor: parseMajorToMinor(this.initialBalanceInput(), dec),
      includeInTotal: this.includeInTotalInput(),
      accountKind: kind,
      creditLimitMinor: kind === 'credit_card' ? parseMajorToMinor(this.creditLimitInput() || 0, dec) : null,
      statementDay: kind === 'credit_card' ? Number(this.statementDayInput()) || 15 : null,
      dueDay: kind === 'credit_card' ? Number(this.dueDayInput()) || 5 : null
    });
    this.formOpen.set(false);
  }

  async removeAccount(acc: AccountWithBalance): Promise<void> {
    await this.store.deleteAccount(acc.id);
  }

  async openTransfer(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: TransactionModalComponent,
      componentProps: { presetType: 'transfer' }
    });
    await modal.present();
  }

  async openPayCardBill(card: AccountWithBalance): Promise<void> {
    const cc = card.creditCardSummary;
    const payAmount = cc && cc.billedDueMinor > 0 ? cc.billedDueMinor : cc?.outstandingMinor ?? 0;
    const bankAcc =
      this.store.standardAccounts().find((a) => a.id !== card.id) ??
      this.store.activeAccounts().find((a) => a.id !== card.id);

    const modal = await this.modalCtrl.create({
      component: TransactionModalComponent,
      componentProps: {
        presetType: 'transfer',
        presetAccountId: bankAcc?.id,
        presetToAccountId: card.id,
        presetAmountMinor: payAmount > 0 ? payAmount : undefined,
        presetNote: `${card.name} Bill Payment`
      }
    });
    await modal.present();
  }

  filterRecordsByAccount(acc: AccountWithBalance): void {
    this.store.filterAccountId.set(acc.id);
    void this.router.navigateByUrl('/tabs/records');
  }
}
