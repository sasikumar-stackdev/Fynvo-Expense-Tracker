import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, Input, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonModal,
  IonTitle,
  IonToggle,
  IonToolbar
} from '@ionic/angular/standalone';
import { minorToMajor, parseMajorToMinor } from '@fynvo/shared';
import { BackNavigationService } from '../core/back-navigation.service';
import { FinanceStore } from '../core/finance.store';

@Component({
  selector: 'app-safe-spend-banner',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonModal,
    IonTitle,
    IonToggle,
    IonToolbar
  ],
  template: `
    @let sts = store.safeToSpend();
    @let gaugePct = todayUsedPercent();
    <div
      class="sts-card mm-card"
      [class.compact]="compact"
      [class.status-tight]="sts.status === 'tight'"
      [class.status-overspent]="sts.status === 'overspent'"
      [class.status-setup]="sts.status === 'needs_setup'"
    >
      <div class="sts-top">
        <div class="sts-status-group">
          <span class="sts-live-pill" [class]="'pill-' + sts.status">
            <span class="live-dot"></span>
            <span>Safe to Spend Today</span>
          </span>
          @if (sts.source !== 'unset') {
            <span class="sts-meta-chip">
              {{ sourceLabel(sts.source) }} &middot; {{ sts.daysRemainingInCycle }}d left
            </span>
          }
        </div>

        <div class="sts-toolbar">
          <button type="button" class="sts-goals-pill" (click)="openGoals()">
            <ion-icon name="flag-outline"></ion-icon>
            @if (store.activeGoalPots().length > 0) {
              <span>Goals &middot; {{ store.formatMoney(store.totalGoalSavedMinor()) }}</span>
            } @else {
              <span>+ Goal Pot</span>
            }
          </button>

          <button
            type="button"
            class="sts-circle-btn"
            (click)="openConfigModal()"
            aria-label="Configure Safe to Spend"
            title="Configure Safe to Spend"
          >
            <ion-icon name="settings-outline"></ion-icon>
          </button>

          @if (sts.source !== 'unset') {
            <button
              type="button"
              class="sts-circle-btn"
              (click)="expanded.set(!expanded())"
              [attr.aria-expanded]="expanded()"
              aria-label="Toggle daily allowance breakdown"
              title="Allowance math breakdown"
            >
              <ion-icon name="chevron-down-outline" [class.rotated]="expanded()"></ion-icon>
            </button>
          }
        </div>
      </div>

      @if (sts.status === 'needs_setup') {
        <div class="sts-setup-box">
          <div class="setup-copy">
            <strong>Unlock your daily spending limit</strong>
            <span class="mm-muted">Set a monthly budget or spending cap so Fynvo can track what is safe to spend today.</span>
          </div>
          <ion-button size="small" (click)="openConfigModal()">Set Cap</ion-button>
        </div>
      } @else {
        <div class="sts-hero-grid">
          <div class="sts-hero-left">
            <div class="sts-hero-value-row">
              <span
                class="sts-hero-amt mm-num"
                [class.amt-ok]="sts.todayRemainingMinor >= 0 && sts.status === 'on_track'"
                [class.amt-tight]="sts.status === 'tight'"
                [class.amt-over]="sts.todayRemainingMinor < 0 || sts.status === 'overspent'"
              >
                {{ store.formatMoney(Math.abs(sts.todayRemainingMinor)) }}
              </span>
              <span class="sts-hero-suffix">
                {{ sts.todayRemainingMinor >= 0 ? 'left today' : 'over today' }}
              </span>
            </div>

            <div class="sts-gauge-wrap">
              <div class="sts-gauge-track">
                <div
                  class="sts-gauge-fill"
                  [style.width.%]="gaugePct"
                  [class.fill-tight]="sts.status === 'tight'"
                  [class.fill-over]="sts.status === 'overspent' || sts.todayRemainingMinor < 0"
                ></div>
              </div>
              <div class="sts-gauge-labels">
                <span class="mm-muted">
                  Spent today: <strong class="mm-num">{{ store.formatMoney(sts.todaySpentMinor) }}</strong>
                </span>
                <span class="mm-muted">
                  Pace: <strong class="mm-num">{{ store.formatMoney(sts.dailyAllowanceMinor) }}/day</strong>
                </span>
              </div>
            </div>
          </div>

          @if (!compact) {
            <div class="sts-ring-box" aria-hidden="true">
              <svg viewBox="0 0 64 64" class="sts-ring-svg">
                <circle class="ring-bg" cx="32" cy="32" r="26"></circle>
                <circle
                  class="ring-fg"
                  [class.fg-tight]="sts.status === 'tight'"
                  [class.fg-over]="sts.status === 'overspent' || sts.todayRemainingMinor < 0"
                  cx="32"
                  cy="32"
                  r="26"
                  [attr.stroke-dasharray]="163.36"
                  [attr.stroke-dashoffset]="ringDashOffset()"
                ></circle>
              </svg>
              <div class="ring-label">
                <strong class="mm-num">{{ remainingTodayPct() }}%</strong>
                <span>left</span>
              </div>
            </div>
          }
        </div>
      }

      @if (expanded() && sts.source !== 'unset') {
        <div class="sts-breakdown">
          <div class="bd-row">
            <span class="bd-label">
              <span class="bd-dot dot-base"></span>
              Monthly Base ({{ sourceLabel(sts.source) }})
            </span>
            <strong class="mm-num">{{ store.formatMoney(sts.basePoolMinor) }}</strong>
          </div>
          @if (sts.committedUpcomingBillsMinor > 0) {
            <div class="bd-row">
              <span class="bd-label">
                <span class="bd-dot dot-bill"></span>
                Upcoming Bills Reserved
              </span>
              <strong class="mm-num mm-amount-expense">−{{ store.formatMoney(sts.committedUpcomingBillsMinor) }}</strong>
            </div>
          }
          @if (sts.committedGoalsMinor > 0) {
            <div class="bd-row">
              <span class="bd-label">
                <span class="bd-dot dot-goal"></span>
                Goal Pots Monthly Reserve
              </span>
              <strong class="mm-num mm-amount-expense">−{{ store.formatMoney(sts.committedGoalsMinor) }}</strong>
            </div>
          }
          <div class="bd-row">
            <span class="bd-label">
              <span class="bd-dot dot-spent"></span>
              Spent Before Today
            </span>
            <strong class="mm-num mm-amount-expense">−{{ store.formatMoney(sts.spentBeforeTodayMinor) }}</strong>
          </div>
          <div class="bd-row bd-summary">
            <span>Pool Left ({{ sts.daysRemainingInCycle }}d incl. today)</span>
            <strong
              class="mm-num"
              [class.mm-amount-income]="sts.remainingPoolMinor >= 0"
              [class.mm-amount-expense]="sts.remainingPoolMinor < 0"
            >
              {{ store.formatMoney(sts.remainingPoolMinor) }}
            </strong>
          </div>
        </div>
      }
    </div>

    <ion-modal [isOpen]="configOpen()" (didDismiss)="configOpen.set(false)">
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-buttons slot="start">
              <ion-button (click)="configOpen.set(false)">Cancel</ion-button>
            </ion-buttons>
            <ion-title>Safe-to-Spend Settings</ion-title>
            <ion-buttons slot="end">
              <ion-button strong="true" (click)="saveConfig()">Save</ion-button>
            </ion-buttons>
          </ion-toolbar>
        </ion-header>
        <ion-content class="ion-padding">
          <div class="config-form">
            <div class="config-hero mm-card">
              <div class="config-hero-badge">
                <ion-icon name="shield-checkmark-outline"></ion-icon>
              </div>
              <div>
                <strong>Smart Daily Allowance</strong>
                <p class="mm-muted">
                  Starts from your Monthly Cap (or Monthly Budgets / Income), automatically locks away upcoming recurring bills and active Goal Pot savings, and divides the rest cleanly by remaining days.
                </p>
              </div>
            </div>

            <div class="field-card mm-card">
              <label class="field-label">
                <span>Custom Monthly Spending Cap</span>
                <div class="currency-input-wrap">
                  <span class="curr-prefix">{{ store.settings().currencySymbol }}</span>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    class="mm-input no-border"
                    placeholder="0 = Auto (Budgets / Income)"
                    [ngModel]="baseCapInput()"
                    (ngModelChange)="baseCapInput.set($event)"
                  />
                </div>
                <span class="mm-muted helper-txt">Set to 0 to automatically follow your Monthly Budgets (or Month Income).</span>
              </label>
            </div>

            <div class="toggle-card mm-card">
              <div class="toggle-row">
                <div>
                  <strong>Reserve Goal Pots Monthly Savings</strong>
                  <span class="mm-muted">Locks away planned Goal Pot deposits from daily spend</span>
                </div>
                <ion-toggle
                  [checked]="reserveGoalsInput()"
                  (ionChange)="reserveGoalsInput.set($event.detail.checked)"
                ></ion-toggle>
              </div>
              <div class="toggle-divider"></div>
              <div class="toggle-row">
                <div>
                  <strong>Reserve Upcoming Recurring Bills</strong>
                  <span class="mm-muted">Protects active recurring expenses still due this month</span>
                </div>
                <ion-toggle
                  [checked]="reserveBillsInput()"
                  (ionChange)="reserveBillsInput.set($event.detail.checked)"
                ></ion-toggle>
              </div>
            </div>
          </div>
        </ion-content>
      </ng-template>
    </ion-modal>
  `,
  styles: [`
    .sts-card {
      position: relative;
      padding: 14px 16px;
      margin-bottom: 12px;
      border-radius: 18px;
      background:
        radial-gradient(circle at top right, color-mix(in srgb, var(--ion-color-primary) 14%, transparent), transparent 62%),
        var(--mm-surface);
      border: 1px solid color-mix(in srgb, var(--ion-color-primary) 26%, var(--mm-border));
      display: flex;
      flex-direction: column;
      gap: 11px;
      box-shadow: var(--mm-shadow-sm);
    }
    .sts-card.compact {
      padding: 12px 14px;
      gap: 9px;
    }
    .sts-card.status-tight {
      background:
        radial-gradient(circle at top right, rgba(217, 119, 6, 0.14), transparent 62%),
        var(--mm-surface);
      border-color: color-mix(in srgb, var(--ion-color-warning) 42%, var(--mm-border));
    }
    .sts-card.status-overspent {
      background:
        radial-gradient(circle at top right, rgba(201, 42, 42, 0.13), transparent 62%),
        var(--mm-surface);
      border-color: color-mix(in srgb, var(--mm-expense) 42%, var(--mm-border));
    }
    .sts-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .sts-status-group {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .sts-live-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      background: color-mix(in srgb, var(--mm-income) 14%, transparent);
      color: var(--mm-income);
    }
    .live-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
      box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 22%, transparent);
    }
    .sts-live-pill.pill-tight {
      background: rgba(217, 119, 6, 0.14);
      color: #b45309;
    }
    :host-context(.ion-palette-dark) .sts-live-pill.pill-tight,
    :host-context(.ion-palette-dark) .amt-tight {
      color: #fbbf24;
    }
    .sts-live-pill.pill-overspent {
      background: color-mix(in srgb, var(--mm-expense) 14%, transparent);
      color: var(--mm-expense);
    }
    .sts-live-pill.pill-needs_setup {
      background: color-mix(in srgb, var(--mm-text-muted) 14%, transparent);
      color: var(--mm-text-muted);
    }
    .sts-meta-chip {
      font-size: 11px;
      font-weight: 600;
      color: var(--mm-text-muted);
    }
    .sts-toolbar {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
    }
    .sts-goals-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--ion-color-primary) 28%, var(--mm-border));
      background: color-mix(in srgb, var(--ion-color-primary) 10%, var(--mm-surface));
      color: var(--mm-accent-readable);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.14s var(--mm-ease), background 0.14s var(--mm-ease);
    }
    .sts-goals-pill:hover {
      background: color-mix(in srgb, var(--ion-color-primary) 16%, var(--mm-surface));
    }
    .sts-circle-btn {
      width: 30px;
      height: 30px;
      border-radius: 999px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .sts-circle-btn ion-icon {
      font-size: 15px;
      transition: transform 0.2s var(--mm-ease);
    }
    .sts-circle-btn ion-icon.rotated {
      transform: rotate(180deg);
    }
    .sts-setup-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .setup-copy {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 13px;
    }
    .setup-copy span {
      font-size: 12px;
    }
    .sts-hero-grid {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .sts-hero-left {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .sts-hero-value-row {
      display: flex;
      align-items: baseline;
      gap: 7px;
      flex-wrap: wrap;
    }
    .sts-hero-amt {
      font-size: 23px;
      font-weight: 800;
      line-height: 1.1;
    }
    .sts-card.compact .sts-hero-amt {
      font-size: 20px;
    }
    .amt-ok {
      color: var(--mm-income);
    }
    .amt-tight {
      color: #b45309;
    }
    .amt-over {
      color: var(--mm-expense);
    }
    .sts-hero-suffix {
      font-size: 13px;
      font-weight: 700;
      color: var(--mm-text-muted);
    }
    .sts-gauge-wrap {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .sts-gauge-track {
      height: 7px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--mm-border) 65%, transparent);
      overflow: hidden;
    }
    .sts-gauge-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--mm-income), color-mix(in srgb, var(--mm-income) 70%, #34d399));
      transition: width 0.45s var(--mm-ease);
    }
    .sts-gauge-fill.fill-tight {
      background: linear-gradient(90deg, #f59e0b, #d97706);
    }
    .sts-gauge-fill.fill-over {
      background: linear-gradient(90deg, #ef4444, var(--mm-expense));
    }
    .sts-gauge-labels {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      flex-wrap: wrap;
    }
    .sts-ring-box {
      position: relative;
      width: 64px;
      height: 64px;
      flex-shrink: 0;
    }
    .sts-ring-svg {
      width: 64px;
      height: 64px;
      transform: rotate(-90deg);
    }
    .ring-bg {
      fill: none;
      stroke: var(--mm-border);
      stroke-width: 6;
    }
    .ring-fg {
      fill: none;
      stroke: var(--mm-income);
      stroke-width: 6;
      stroke-linecap: round;
      transition: stroke-dashoffset 0.5s var(--mm-ease);
    }
    .ring-fg.fg-tight {
      stroke: #d97706;
    }
    .ring-fg.fg-over {
      stroke: var(--mm-expense);
    }
    .ring-label {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      line-height: 1.05;
    }
    .ring-label strong {
      font-size: 12px;
    }
    .ring-label span {
      font-size: 10px;
      color: var(--mm-text-muted);
    }
    .sts-breakdown {
      border-top: 1px dashed var(--mm-border);
      padding-top: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
    }
    .bd-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .bd-label {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: var(--mm-text-muted);
    }
    .bd-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .dot-base { background: var(--ion-color-primary); }
    .dot-bill { background: #d97706; }
    .dot-goal { background: #0284c7; }
    .dot-spent { background: var(--mm-expense); }
    .bd-summary {
      border-top: 1px solid var(--mm-border);
      padding-top: 6px;
      margin-top: 2px;
      font-weight: 700;
    }
    .config-form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .config-hero {
      padding: 14px;
      display: flex;
      align-items: flex-start;
      gap: 12px;
      font-size: 13px;
    }
    .config-hero-badge {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--ion-color-primary) 14%, transparent);
      color: var(--mm-accent-readable);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      flex-shrink: 0;
    }
    .config-hero p {
      margin: 4px 0 0;
      font-size: 12px;
      line-height: 1.45;
    }
    .field-card {
      padding: 14px;
    }
    .field-label {
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 14px;
      font-weight: 700;
    }
    .currency-input-wrap {
      display: flex;
      align-items: center;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      overflow: hidden;
    }
    .curr-prefix {
      padding: 10px 12px;
      font-weight: 800;
      color: var(--mm-text-muted);
      border-right: 1px solid var(--mm-border);
    }
    .mm-input.no-border {
      flex: 1;
      border: none;
      background: transparent;
      padding: 10px 12px;
      color: var(--mm-text);
      font-size: 16px;
      outline: none;
    }
    .helper-txt {
      font-size: 12px;
      font-weight: 400;
    }
    .toggle-card {
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .toggle-divider {
      height: 1px;
      background: var(--mm-border);
    }
    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .toggle-row > div {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 13px;
    }
    .toggle-row span {
      font-size: 12px;
    }
  `]
})
export class SafeSpendBannerComponent {
  readonly store = inject(FinanceStore);
  private readonly router = inject(Router);
  private readonly backNav = inject(BackNavigationService);
  private readonly elRef = inject(ElementRef<HTMLElement>);
  readonly Math = Math;

  constructor() {
    const unregister = this.backNav.registerHandler(85, () => {
      if (this.elRef.nativeElement.closest('.ion-page-hidden')) return false;
      if (this.expanded()) {
        this.expanded.set(false);
        return true;
      }
      return false;
    });
    inject(DestroyRef).onDestroy(() => unregister());
  }

  @Input() compact = false;

  readonly expanded = signal(false);
  readonly configOpen = signal(false);
  readonly baseCapInput = signal<number>(0);
  readonly reserveGoalsInput = signal(true);
  readonly reserveBillsInput = signal(true);

  readonly todayUsedPercent = computed(() => {
    const sts = this.store.safeToSpend();
    if (sts.dailyAllowanceMinor <= 0) {
      return sts.todaySpentMinor > 0 ? 100 : 0;
    }
    return Math.min(100, Math.max(0, Math.round((sts.todaySpentMinor / sts.dailyAllowanceMinor) * 100)));
  });

  readonly remainingTodayPct = computed(() => {
    const sts = this.store.safeToSpend();
    if (sts.dailyAllowanceMinor <= 0 || sts.todayRemainingMinor <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((sts.todayRemainingMinor / sts.dailyAllowanceMinor) * 100)));
  });

  readonly ringDashOffset = computed(() => {
    const circumference = 163.36;
    const ratio = this.remainingTodayPct() / 100;
    return circumference * (1 - ratio);
  });

  sourceLabel(source: 'custom' | 'budgets' | 'income' | 'unset'): string {
    switch (source) {
      case 'custom':
        return 'Custom Cap';
      case 'budgets':
        return 'Budgets';
      case 'income':
        return 'Month Income';
      default:
        return 'Unset';
    }
  }

  openGoals(): void {
    void this.router.navigate(['/tabs/budgets'], { queryParams: { tab: 'goals' } });
  }

  openConfigModal(): void {
    const cfg = this.store.settings();
    this.baseCapInput.set(
      cfg.monthlySafeSpendBaseMinor && cfg.monthlySafeSpendBaseMinor > 0
        ? minorToMajor(cfg.monthlySafeSpendBaseMinor, cfg.decimalPlaces)
        : 0
    );
    this.reserveGoalsInput.set(cfg.includeGoalReserveInSafeSpend ?? true);
    this.reserveBillsInput.set(cfg.includeRecurringBillsInSafeSpend ?? true);
    this.configOpen.set(true);
  }

  async saveConfig(): Promise<void> {
    const decimals = this.store.settings().decimalPlaces;
    const capMinor = parseMajorToMinor(this.baseCapInput() || 0, decimals);
    await this.store.updateSettings({
      monthlySafeSpendBaseMinor: capMinor > 0 ? capMinor : null,
      includeGoalReserveInSafeSpend: this.reserveGoalsInput(),
      includeRecurringBillsInSafeSpend: this.reserveBillsInput()
    });
    this.configOpen.set(false);
  }
}
