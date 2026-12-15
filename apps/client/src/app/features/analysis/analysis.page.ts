import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, computed, effect, ElementRef, inject, OnDestroy, signal, untracked, ViewChild } from '@angular/core';
import {
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonMenuButton,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToolbar
} from '@ionic/angular/standalone';
import { Chart } from 'chart.js/auto';
import { FinanceStore } from '../../core/finance.store';
import { ThemeService } from '../../core/theme.service';
import { PeriodHeaderComponent } from '../../shared/period-header.component';
import { SummaryStripComponent } from '../../shared/summary-strip.component';

type AnalysisMode = 'expense_overview' | 'income_overview' | 'cash_flow' | 'account_analysis';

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
              <h3>{{ chartTitle() }}</h3>
              @if ((mode() === 'expense_overview' || mode() === 'income_overview') && hiddenCategoryIds().size > 0) {
                <button type="button" class="reset-legend-btn" (click)="showAllCategories()">
                  Show all ({{ activeBreakdown().length }})
                </button>
              }
            </div>
            <div class="canvas-box">
              <canvas #chartCanvas></canvas>
            </div>

            @if ((mode() === 'expense_overview' || mode() === 'income_overview') && activeBreakdown().length > 0) {
              <div class="legend-section">
                <div class="legend-hint mm-muted">Tap a category to hide or show it on the chart</div>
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
          </div>

          <div class="breakdown-card mm-card">
            <h3>Breakdown</h3>

            @if (mode() === 'expense_overview' || mode() === 'income_overview') {
              @if (activeBreakdown().length === 0) {
                <p class="mm-muted empty-msg">No {{ mode() === 'expense_overview' ? 'expense' : 'income' }} records in this period.</p>
              } @else {
                <div class="breakdown-list">
                  @for (row of activeBreakdown(); track row.category.id) {
                    <div class="breakdown-row">
                      <div class="row-top">
                        <span class="cat-dot" [style.background]="row.category.color">
                          <ion-icon [name]="row.category.icon"></ion-icon>
                        </span>
                        <span class="row-name">{{ row.category.name }}</span>
                        <span class="row-pct mm-muted">{{ row.percentage.toFixed(1) }}%</span>
                        <strong class="row-amt">{{ store.formatMoney(row.totalMinor) }}</strong>
                      </div>
                      <div class="bar-track">
                        <div class="bar-fill" [style.width.%]="row.percentage" [style.background]="row.category.color"></div>
                      </div>
                    </div>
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
      margin-bottom: 10px;
    }
    .chart-head h3 {
      margin: 0;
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
    .row-name {
      flex: 1;
      font-weight: 600;
    }
    .row-pct {
      font-size: 12px;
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
  readonly mode = signal<AnalysisMode>('expense_overview');
  readonly hiddenCategoryIds = signal<Set<string>>(new Set());

  @ViewChild('chartCanvas') chartCanvas?: ElementRef<HTMLCanvasElement>;
  private chartInstance: Chart | null = null;
  private readonly viewReady = signal(false);

  readonly activeBreakdown = computed(() =>
    this.mode() === 'income_overview'
      ? this.store.getCategoryBreakdown('income')
      : this.store.getCategoryBreakdown('expense')
  );

  readonly chartTitle = computed(() => {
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
    effect(() => {
      if (!this.viewReady()) return;
      // Track dependencies reactively
      this.mode();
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
      this.mode.set(val);
    }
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

    if (this.chartInstance) {
      this.chartInstance.toggleDataVisibility(index);
      this.chartInstance.update();
    }
  }

  showAllCategories(): void {
    const items = this.activeBreakdown();
    const chart = this.chartInstance;
    if (chart) {
      items.forEach((item, idx) => {
        if (this.hiddenCategoryIds().has(item.category.id) && !chart.getDataVisibility(idx)) {
          chart.toggleDataVisibility(idx);
        }
      });
      chart.update();
    }
    this.hiddenCategoryIds.set(new Set());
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
      const items = this.activeBreakdown();
      const hidden = untracked(() => this.hiddenCategoryIds());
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
          plugins: {
            legend: {
              display: false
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
