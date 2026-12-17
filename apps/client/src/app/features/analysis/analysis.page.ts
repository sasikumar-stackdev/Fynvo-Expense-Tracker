import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  NgZone,
  OnDestroy,
  signal,
  untracked,
  ViewChild
} from '@angular/core';
import { Transaction } from '@fynvo/shared';
import {
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonMenuButton,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToolbar,
  ModalController
} from '@ionic/angular/standalone';
import { Chart } from 'chart.js/auto';
import { BackNavigationService } from '../../core/back-navigation.service';
import { FinanceStore } from '../../core/finance.store';
import { ThemeService } from '../../core/theme.service';
import { PeriodHeaderComponent } from '../../shared/period-header.component';
import { SummaryStripComponent } from '../../shared/summary-strip.component';
import { TransactionModalComponent } from '../transaction-modal/transaction-modal.component';

type AnalysisMode = 'expense_overview' | 'income_overview' | 'cash_flow' | 'account_analysis';
type CategoryChartStyle = 'doughnut' | 'bar';

@Component({
  selector: 'app-analysis-page',
  standalone: true,
  imports: [
    CommonModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonTitle,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonIcon,
    PeriodHeaderComponent,
    SummaryStripComponent
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-menu-button class="mm-mobile-only"></ion-menu-button>
        </ion-buttons>
        <ion-title>Analysis</ion-title>
      </ion-toolbar>
      <app-period-header></app-period-header>
      <app-summary-strip></app-summary-strip>
    </ion-header>

    <ion-content>
      <div class="page-wrap">
        <ion-segment [value]="mode()" (ionChange)="onModeChange($event.detail.value)">
          <ion-segment-button value="expense_overview">Expense</ion-segment-button>
          <ion-segment-button value="income_overview">Income</ion-segment-button>
          <ion-segment-button value="cash_flow">Flow</ion-segment-button>
          <ion-segment-button value="account_analysis">Accounts</ion-segment-button>
        </ion-segment>

        <div class="analysis-grid">
          <div class="chart-card mm-card">
            <div class="chart-head">
              <div class="chart-title-wrap">
                @if (selectedCategory()) {
                  <button
                    type="button"
                    class="back-chip"
                    (click)="clearSelectedCategory()"
                    aria-label="Back to all categories"
                  >
                    <ion-icon name="arrow-back-outline"></ion-icon>
                    <span>All</span>
                  </button>
                }
                <h3>{{ chartTitle() }}</h3>
              </div>

              @if (isCategoryMode()) {
                <div class="chart-actions">
                  @if (!selectedCategory()) {
                    <div class="style-switch" role="group" aria-label="Chart type">
                      <button
                        type="button"
                        class="style-btn"
                        [class.active]="chartStyle() === 'doughnut'"
                        (click)="setChartStyle('doughnut')"
                        aria-label="Pie chart"
                      >
                        <ion-icon name="pie-chart-outline"></ion-icon>
                      </button>
                      <button
                        type="button"
                        class="style-btn"
                        [class.active]="chartStyle() === 'bar'"
                        (click)="setChartStyle('bar')"
                        aria-label="Bar chart"
                      >
                        <ion-icon name="bar-chart-outline"></ion-icon>
                      </button>
                    </div>
                  }
                  @if (!selectedCategory() && hiddenCategoryIds().size > 0) {
                    <button type="button" class="reset-legend-btn" (click)="showAllCategories()">
                      Show all ({{ activeBreakdown().length }})
                    </button>
                  }
                </div>
              }
            </div>
            <div class="canvas-box">
              <canvas #chartCanvas></canvas>
            </div>

            @if (isCategoryMode() && activeBreakdown().length > 0 && !selectedCategory()) {
              <div class="legend-section">
                <div class="legend-hint mm-muted">
                  Tap a chart slice/bar or breakdown row to view records • Tap a pill to hide/show
                </div>
                <div class="chart-legend-grid">
                  @for (row of activeBreakdown(); track row.category.id; let idx = $index) {
                    <button
                      type="button"
                      class="legend-pill"
                      [class.is-hidden]="isCategoryHidden(row.category.id)"
                      (click)="toggleCategorySlice(row.category.id, idx)"
                    >
                      <span class="legend-swatch" [style.background]="row.category.color"></span>
                      <span class="legend-name">{{ row.category.name }}</span>
                      <span class="legend-pct">{{ row.percentage.toFixed(0) }}%</span>
                      <ion-icon
                        class="legend-eye"
                        [name]="isCategoryHidden(row.category.id) ? 'eye-off-outline' : 'eye-outline'"
                      ></ion-icon>
                    </button>
                  }
                </div>
              </div>
            }

            @if (isCategoryMode() && selectedCategory(); as sel) {
              <div class="selected-meta-strip">
                <span class="cat-dot sm" [style.background]="sel.category.color">
                  <ion-icon [name]="sel.category.icon"></ion-icon>
                </span>
                <span class="selected-meta-text">
                  <strong>{{ sel.transactionCount }}</strong>
                  {{ sel.transactionCount === 1 ? 'record' : 'records' }} •
                  <strong class="mm-num">{{ store.formatMoney(sel.totalMinor) }}</strong>
                  ({{ sel.percentage.toFixed(1) }}%)
                </span>
                <button type="button" class="reset-legend-btn" (click)="clearSelectedCategory()">
                  All categories
                </button>
              </div>
            }
          </div>

          <div class="breakdown-card mm-card">
            <h3>Breakdown</h3>

            @if (isCategoryMode()) {
              @if (activeBreakdown().length === 0) {
                <p class="mm-muted empty-msg">No {{ mode() === 'expense_overview' ? 'expense' : 'income' }} records in this period.</p>
              } @else {
                <div class="breakdown-list">
                  @for (row of activeBreakdown(); track row.category.id) {
                    <button
                      type="button"
                      class="breakdown-row interactive-row"
                      [class.is-selected]="selectedCategoryId() === row.category.id"
                      (click)="selectCategory(row.category.id)"
                    >
                      <div class="row-top">
                        <span class="cat-dot" [style.background]="row.category.color">
                          <ion-icon [name]="row.category.icon"></ion-icon>
                        </span>
                        <div class="row-label-col">
                          <span class="row-name">{{ row.category.name }}</span>
                          <span class="row-count mm-muted">
                            {{ row.transactionCount }} {{ row.transactionCount === 1 ? 'record' : 'records' }}
                          </span>
                        </div>
                        <span class="row-pct mm-muted mm-num">{{ row.percentage.toFixed(1) }}%</span>
                        <strong class="row-amt mm-num">{{ store.formatMoney(row.totalMinor) }}</strong>
                        <ion-icon class="row-chevron" name="chevron-forward"></ion-icon>
                      </div>
                      <div class="bar-track">
                        <div class="bar-fill" [style.width.%]="row.percentage" [style.background]="row.category.color"></div>
                      </div>
                    </button>
                  }
                </div>
              }
            } @else if (mode() === 'account_analysis') {
              <div class="breakdown-list">
                @for (acc of store.accountsWithBalances(); track acc.id) {
                  <div class="breakdown-row account-row">
                    <span class="cat-dot" [style.background]="acc.color">
                      <ion-icon [name]="acc.icon"></ion-icon>
                    </span>
                    <span class="row-name">{{ acc.name }}</span>
                    <strong
                      [class.mm-amount-income]="acc.balanceMinor >= 0"
                      [class.mm-amount-expense]="acc.balanceMinor < 0"
                    >
                      {{ store.formatMoney(acc.balanceMinor) }}
                    </strong>
                  </div>
                }
              </div>
            } @else {
              <div class="flow-stats">
                <div class="flow-stat">
                  <span class="mm-muted">Total Income</span>
                  <strong class="mm-amount-income">{{ store.formatMoney(store.periodTotals().incomeMinor) }}</strong>
                </div>
                <div class="flow-stat">
                  <span class="mm-muted">Total Expense</span>
                  <strong class="mm-amount-expense">{{ store.formatMoney(store.periodTotals().expenseMinor) }}</strong>
                </div>
                <div class="flow-stat">
                  <span class="mm-muted">Net Cash Flow</span>
                  <strong
                    [class.mm-amount-income]="store.periodTotals().netMinor >= 0"
                    [class.mm-amount-expense]="store.periodTotals().netMinor < 0"
                  >
                    {{ store.formatMoney(store.periodTotals().netMinor, true) }}
                  </strong>
                </div>
              </div>
            }
          </div>
        </div>

        @if (isCategoryMode() && selectedCategory(); as sel) {
          <div class="records-card mm-card">
            <div class="records-head">
              <div class="records-title-wrap">
                <span class="cat-dot" [style.background]="sel.category.color">
                  <ion-icon [name]="sel.category.icon"></ion-icon>
                </span>
                <div>
                  <h3>{{ sel.category.name }} Records</h3>
                  <span class="mm-muted records-sub">
                    {{ selectedCategoryRecords().length }}
                    {{ selectedCategoryRecords().length === 1 ? 'record' : 'records' }} • Total
                    <strong class="mm-num">{{ store.formatMoney(sel.totalMinor) }}</strong>
                  </span>
                </div>
              </div>
              <button type="button" class="reset-legend-btn" (click)="clearSelectedCategory()">
                Clear filter
              </button>
            </div>

            <div class="category-records-list">
              @for (tx of selectedCategoryRecords(); track tx.id) {
                <button type="button" class="cat-tx-row" (click)="openTransaction(tx)">
                  <div class="cat-tx-main">
                    <span class="cat-tx-note">{{ tx.note || sel.category.name }}</span>
                    <span class="cat-tx-meta mm-muted">
                      {{ getAccountName(tx.accountId) }} • {{ formatTxDate(tx.occurredAt) }}
                      @if (tx.items && tx.items.length > 0) {
                        <span class="item-count-pill">{{ tx.items.length }} items</span>
                      }
                    </span>
                  </div>
                  <strong
                    class="cat-tx-amt mm-num"
                    [class.mm-amount-expense]="tx.type === 'expense'"
                    [class.mm-amount-income]="tx.type === 'income'"
                  >
                    {{ tx.type === 'income' ? '+' : '-' }}{{ store.formatMoney(tx.amountMinor) }}
                  </strong>
                </button>
              }
            </div>
          </div>
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .page-wrap {
      max-width: 1120px;
      margin: 0 auto;
      padding: clamp(12px, 2vw, 18px) clamp(10px, 2.2vw, 18px) 32px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .analysis-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
    }
    @media (min-width: 900px) {
      .analysis-grid {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      }
    }
    .chart-card, .breakdown-card {
      padding: clamp(14px, 2vw, 18px);
      border-radius: 18px;
      min-width: 0;
    }
    .chart-card h3, .breakdown-card h3 {
      margin: 0 0 12px;
      font-size: 16px;
      font-weight: 800;
    }
    .chart-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .chart-head h3 {
      margin: 0;
    }
    .chart-title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .chart-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .style-switch {
      display: inline-flex;
      padding: 2px;
      border-radius: 999px;
      background: var(--mm-surface-elevated);
      border: 1px solid var(--mm-border);
      gap: 2px;
    }
    .style-btn {
      width: 30px;
      height: 26px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: var(--mm-text-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 15px;
      cursor: pointer;
    }
    .style-btn.active {
      background: var(--ion-color-primary);
      color: #ffffff;
    }
    .back-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 9px;
      border-radius: 999px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .selected-meta-strip {
      margin-top: 12px;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .selected-meta-text {
      flex: 1;
      font-size: 12.5px;
      min-width: 140px;
    }
    .reset-legend-btn {
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--mm-accent-readable) 36%, var(--mm-border));
      background: color-mix(in srgb, var(--mm-accent-readable) 10%, var(--mm-surface));
      color: var(--mm-accent-readable);
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .canvas-box {
      position: relative;
      height: clamp(220px, 30vh, 270px);
    }
    .legend-section {
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px solid var(--mm-border);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .legend-hint {
      font-size: 11.5px;
    }
    .chart-legend-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
    }
    .legend-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 999px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: opacity 0.16s var(--mm-ease), border-color 0.16s var(--mm-ease), transform 0.12s var(--mm-ease);
    }
    .legend-pill:hover {
      border-color: color-mix(in srgb, var(--mm-accent-readable) 45%, var(--mm-border));
    }
    .legend-pill.is-hidden {
      opacity: 0.48;
      background: var(--mm-bg);
    }
    .legend-pill.is-hidden .legend-name {
      text-decoration: line-through;
    }
    .legend-swatch {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .legend-pct {
      font-size: 11px;
      font-weight: 700;
      color: var(--mm-text-muted);
      font-variant-numeric: tabular-nums lining-nums;
    }
    .legend-eye {
      font-size: 14px;
      color: var(--mm-text-muted);
    }
    .breakdown-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .breakdown-row {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .breakdown-row.interactive-row {
      width: 100%;
      text-align: left;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 14px;
      padding: 8px 10px;
      margin: -4px 0;
      color: var(--mm-text);
      cursor: pointer;
      transition: background 0.16s var(--mm-ease), border-color 0.16s var(--mm-ease);
    }
    .breakdown-row.interactive-row:hover {
      background: var(--mm-surface-elevated);
      border-color: var(--mm-border);
    }
    .breakdown-row.interactive-row.is-selected {
      background: color-mix(in srgb, var(--ion-color-primary) 10%, var(--mm-surface-elevated));
      border-color: color-mix(in srgb, var(--mm-accent-readable) 42%, var(--mm-border));
    }
    .breakdown-row.account-row {
      flex-direction: row;
      align-items: center;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--mm-border);
    }
    .row-top {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
    }
    .cat-dot {
      width: 30px;
      height: 30px;
      border-radius: 10px;
      color: #fff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 15px;
      flex-shrink: 0;
    }
    .cat-dot.sm {
      width: 24px;
      height: 24px;
      border-radius: 8px;
      font-size: 13px;
    }
    .row-label-col {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .row-name {
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .row-count {
      font-size: 11px;
    }
    .row-pct {
      font-size: 12px;
    }
    .row-chevron {
      font-size: 15px;
      color: var(--mm-text-muted);
      flex-shrink: 0;
    }
    .records-card {
      padding: clamp(14px, 2vw, 18px);
      border-radius: 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      animation: mmCardRise 0.22s var(--mm-ease) both;
    }
    .records-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .records-title-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .records-title-wrap h3 {
      margin: 0;
      font-size: 16px;
      font-weight: 800;
    }
    .records-sub {
      font-size: 12px;
    }
    .category-records-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cat-tx-row {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 14px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      text-align: left;
      cursor: pointer;
    }
    .cat-tx-main {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .cat-tx-note {
      font-size: 14px;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cat-tx-meta {
      font-size: 11.5px;
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .item-count-pill {
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      color: var(--mm-accent-readable);
      font-size: 10.5px;
      font-weight: 700;
    }
    .cat-tx-amt {
      font-size: 14.5px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .bar-track {
      height: 7px;
      border-radius: 4px;
      background: var(--mm-bg);
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      border-radius: 4px;
      transition: width 0.45s var(--mm-ease);
    }
    .flow-stats {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .flow-stat {
      display: flex;
      justify-content: space-between;
      padding: 10px 0;
      border-bottom: 1px solid var(--mm-border);
      font-size: 15px;
    }
    .empty-msg {
      padding: 20px 0;
      text-align: center;
    }
  `]
})
export class AnalysisPage implements AfterViewInit, OnDestroy {
  readonly store = inject(FinanceStore);
  private readonly theme = inject(ThemeService);
  private readonly modalCtrl = inject(ModalController);
  private readonly backNav = inject(BackNavigationService);
  private readonly ngZone = inject(NgZone);

  readonly mode = signal<AnalysisMode>('expense_overview');
  readonly chartStyle = signal<CategoryChartStyle>('doughnut');
  readonly hiddenCategoryIds = signal<Set<string>>(new Set());
  readonly selectedCategoryId = signal<string | null>(null);

  @ViewChild('chartCanvas') chartCanvas?: ElementRef<HTMLCanvasElement>;
  private chartInstance: Chart | null = null;
  private readonly viewReady = signal(false);
  private unregisterBackHandler: (() => void) | null = null;

  readonly isCategoryMode = computed(
    () => this.mode() === 'expense_overview' || this.mode() === 'income_overview'
  );

  readonly activeBreakdown = computed(() =>
    this.mode() === 'income_overview'
      ? this.store.getCategoryBreakdown('income')
      : this.store.getCategoryBreakdown('expense')
  );

  readonly selectedCategory = computed(() => {
    const id = this.selectedCategoryId();
    if (!id || !this.isCategoryMode()) return null;
    return this.activeBreakdown().find((row) => row.category.id === id) ?? null;
  });

  readonly selectedCategoryRecords = computed(() => {
    const id = this.selectedCategoryId();
    if (!id || !this.isCategoryMode()) return [];
    const targetType = this.mode() === 'income_overview' ? 'income' : 'expense';
    return this.store
      .periodTransactions()
      .filter((tx) => tx.type === targetType && tx.categoryId === id)
      .slice()
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  });

  readonly chartTitle = computed(() => {
    const sel = this.selectedCategory();
    if (sel) {
      return `${sel.category.name} Timeline`;
    }
    switch (this.mode()) {
      case 'expense_overview':
        return 'Expense by Category';
      case 'income_overview':
        return 'Income by Category';
      case 'cash_flow':
        return 'Income vs Expense Flow';
      case 'account_analysis':
        return 'Account Balances';
    }
  });

  constructor() {
    this.unregisterBackHandler = this.backNav.registerHandler(45, () => {
      if (!this.backNav.isRouteActive('/tabs/analysis')) return false;
      if (this.selectedCategoryId()) {
        this.clearSelectedCategory();
        return true;
      }
      return false;
    });

    effect(() => {
      if (!this.viewReady()) return;
      // Track dependencies reactively
      this.mode();
      this.chartStyle();
      this.selectedCategory();
      this.store.periodTransactions();
      this.store.accountsWithBalances();
      this.store.settings();
      this.theme.isDark();
      this.renderChart();
    });
  }

  ngAfterViewInit(): void {
    this.viewReady.set(true);
    this.renderChart();
  }

  ngOnDestroy(): void {
    this.unregisterBackHandler?.();
    this.unregisterBackHandler = null;
    this.chartInstance?.destroy();
  }

  onModeChange(val: unknown): void {
    if (
      val === 'expense_overview' ||
      val === 'income_overview' ||
      val === 'cash_flow' ||
      val === 'account_analysis'
    ) {
      this.hiddenCategoryIds.set(new Set());
      this.selectedCategoryId.set(null);
      this.mode.set(val);
    }
  }

  setChartStyle(style: CategoryChartStyle): void {
    if (this.chartStyle() === style) return;
    this.chartStyle.set(style);
  }

  selectCategory(categoryId: string): void {
    if (this.selectedCategoryId() === categoryId) {
      this.selectedCategoryId.set(null);
      return;
    }
    this.selectedCategoryId.set(categoryId);
  }

  clearSelectedCategory(): void {
    this.selectedCategoryId.set(null);
  }

  getAccountName(accountId: string): string {
    return this.store.activeAccounts().find((a) => a.id === accountId)?.name ?? 'Account';
  }

  formatTxDate(iso: string): string {
    return new Date(iso).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  async openTransaction(tx: Transaction): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: TransactionModalComponent,
      componentProps: { existing: tx }
    });
    await modal.present();
  }

  isCategoryHidden(categoryId: string): boolean {
    return this.hiddenCategoryIds().has(categoryId);
  }

  toggleCategorySlice(categoryId: string, index: number): void {
    const next = new Set(this.hiddenCategoryIds());
    if (next.has(categoryId)) {
      next.delete(categoryId);
    } else {
      next.add(categoryId);
    }
    this.hiddenCategoryIds.set(next);

    if (this.chartStyle() === 'bar') {
      this.renderChart();
      return;
    }

    if (this.chartInstance) {
      this.chartInstance.toggleDataVisibility(index);
      this.chartInstance.update();
    }
  }

  showAllCategories(): void {
    const items = this.activeBreakdown();
    const chart = this.chartInstance;
    this.hiddenCategoryIds.set(new Set());
    if (this.chartStyle() === 'bar') {
      this.renderChart();
      return;
    }
    if (chart) {
      items.forEach((_, idx) => {
        if (!chart.getDataVisibility(idx)) {
          chart.toggleDataVisibility(idx);
        }
      });
      chart.update();
    }
  }

  private renderChart(): void {
    const canvas = this.chartCanvas?.nativeElement;
    if (!canvas) return;
    this.chartInstance?.destroy();

    const factor = Math.pow(10, this.store.settings().decimalPlaces);
    const currentMode = this.mode();
    const isDark = this.theme.isDark();
    const styles = getComputedStyle(document.documentElement);
    const textColor = styles.getPropertyValue('--mm-text').trim() || (isDark ? '#f1f5f9' : '#101813');
    const mutedColor = styles.getPropertyValue('--mm-text-muted').trim() || (isDark ? '#94a3b8' : '#5a665e');
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(17, 29, 22, 0.08)';
    const incomeColor = styles.getPropertyValue('--mm-income').trim() || '#16804b';
    const expenseColor = styles.getPropertyValue('--mm-expense').trim() || '#c92a2a';

    if (currentMode === 'expense_overview' || currentMode === 'income_overview') {
      const selected = untracked(() => this.selectedCategory());
      if (selected) {
        const records = untracked(() => this.selectedCategoryRecords());
        const useMonthBuckets =
          this.store.periodGranularity() === 'yearly' || this.store.periodGranularity() === 'all';
        const bucketMap = new Map<string, { minor: number; count: number }>();

        for (const tx of [...records].reverse()) {
          const d = new Date(tx.occurredAt);
          const label = useMonthBuckets
            ? d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
            : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
          const cur = bucketMap.get(label) ?? { minor: 0, count: 0 };
          cur.minor += tx.amountMinor;
          cur.count += 1;
          bucketMap.set(label, cur);
        }

        const labels = Array.from(bucketMap.keys());
        const values = Array.from(bucketMap.values());
        this.chartInstance = new Chart(canvas, {
          type: 'bar',
          data: {
            labels,
            datasets: [
              {
                label: selected.category.name,
                data: values.map((v) => v.minor / factor),
                backgroundColor: selected.category.color,
                borderRadius: 8,
                maxBarThickness: 42
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    const entry = values[ctx.dataIndex];
                    if (!entry) return '';
                    const recWord = entry.count === 1 ? 'record' : 'records';
                    return `${this.store.formatMoney(entry.minor)} • ${entry.count} ${recWord}`;
                  }
                }
              }
            },
            scales: {
              x: { ticks: { color: mutedColor }, grid: { color: 'transparent' } },
              y: { ticks: { color: mutedColor }, grid: { color: gridColor } }
            }
          }
        });
        return;
      }

      const items = this.activeBreakdown();
      const hidden = untracked(() => this.hiddenCategoryIds());
      const style = this.chartStyle();

      if (style === 'bar') {
        const visibleItems = items.filter((i) => !hidden.has(i.category.id));
        this.chartInstance = new Chart(canvas, {
          type: 'bar',
          data: {
            labels: visibleItems.length ? visibleItems.map((i) => i.category.name) : ['No Data'],
            datasets: [
              {
                data: visibleItems.length ? visibleItems.map((i) => i.totalMinor / factor) : [0],
                backgroundColor: visibleItems.length
                  ? visibleItems.map((i) => i.category.color)
                  : [isDark ? '#334155' : '#cfd8dc'],
                borderRadius: 8,
                maxBarThickness: 44
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            onClick: (_, elements) => {
              const idx = elements[0]?.index;
              if (idx === undefined) return;
              const picked = visibleItems[idx];
              if (picked) {
                this.ngZone.run(() => this.selectCategory(picked.category.id));
              }
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    const row = visibleItems[ctx.dataIndex];
                    if (!row) return 'No Data';
                    const recWord = row.transactionCount === 1 ? 'record' : 'records';
                    return `${this.store.formatMoney(row.totalMinor)} • ${row.transactionCount} ${recWord}`;
                  }
                }
              }
            },
            scales: {
              x: { ticks: { color: mutedColor }, grid: { color: 'transparent' } },
              y: { ticks: { color: mutedColor }, grid: { color: gridColor } }
            }
          }
        });
        return;
      }

      this.chartInstance = new Chart(canvas, {
        type: 'doughnut',
        data: {
          labels: items.length ? items.map((i) => i.category.name) : ['No Data'],
          datasets: [
            {
              data: items.length ? items.map((i) => i.totalMinor / factor) : [1],
              backgroundColor: items.length
                ? items.map((i) => i.category.color)
                : [isDark ? '#334155' : '#cfd8dc'],
              borderWidth: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_, elements) => {
            const idx = elements[0]?.index;
            if (idx === undefined) return;
            const picked = items[idx];
            if (picked) {
              this.ngZone.run(() => this.selectCategory(picked.category.id));
            }
          },
          plugins: {
            legend: {
              display: false
            },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const row = items[ctx.dataIndex];
                  if (!row) return 'No Data';
                  const recWord = row.transactionCount === 1 ? 'record' : 'records';
                  return `${row.category.name}: ${this.store.formatMoney(row.totalMinor)} (${row.transactionCount} ${recWord})`;
                }
              }
            }
          }
        }
      });
      items.forEach((item, idx) => {
        if (hidden.has(item.category.id)) {
          this.chartInstance?.toggleDataVisibility(idx);
        }
      });
      if (hidden.size > 0) {
        this.chartInstance.update('none');
      }
      return;
    }

    if (currentMode === 'account_analysis') {
      const accounts = this.store.accountsWithBalances();
      this.chartInstance = new Chart(canvas, {
        type: 'bar',
        data: {
          labels: accounts.map((a) => a.name),
          datasets: [
            {
              label: `Balance (${this.store.settings().currencySymbol})`,
              data: accounts.map((a) => a.balanceMinor / factor),
              backgroundColor: accounts.map((a) => a.color),
              borderRadius: 8
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: mutedColor }, grid: { color: 'transparent' } },
            y: { ticks: { color: mutedColor }, grid: { color: gridColor } }
          }
        }
      });
      return;
    }

    // Cash flow grouped by date/month bucket
    const bucketMap = new Map<string, { income: number; expense: number }>();
    for (const tx of this.store.periodTransactions()) {
      const d = new Date(tx.occurredAt);
      const label =
        this.store.periodGranularity() === 'yearly' || this.store.periodGranularity() === 'all'
          ? d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
          : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      const bucket = bucketMap.get(label) ?? { income: 0, expense: 0 };
      if (tx.type === 'income') bucket.income += tx.amountMinor / factor;
      else if (tx.type === 'expense') bucket.expense += tx.amountMinor / factor;
      bucketMap.set(label, bucket);
    }

    const labels = Array.from(bucketMap.keys()).reverse();
    const values = Array.from(bucketMap.values()).reverse();

    this.chartInstance = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Income', data: values.map((v) => v.income), backgroundColor: incomeColor, borderRadius: 6 },
          { label: 'Expense', data: values.map((v) => v.expense), backgroundColor: expenseColor, borderRadius: 6 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: textColor, font: { weight: 600 } }
          }
        },
        scales: {
          x: { ticks: { color: mutedColor }, grid: { color: 'transparent' } },
          y: { ticks: { color: mutedColor }, grid: { color: gridColor } }
        }
      }
    });
  }
}
