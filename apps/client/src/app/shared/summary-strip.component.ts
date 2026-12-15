import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FinanceStore } from '../core/finance.store';

@Component({
  selector: 'app-summary-strip',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="summary-strip">
      <div class="summary-cell pill-expense">
        <span class="label">EXPENSE</span>
        <span class="value mm-amount-expense">{{ store.formatMoney(store.periodTotals().expenseMinor) }}</span>
      </div>
      <div class="summary-cell pill-income">
        <span class="label">INCOME</span>
        <span class="value mm-amount-income">{{ store.formatMoney(store.periodTotals().incomeMinor) }}</span>
      </div>
      <div class="summary-cell pill-net">
        <span class="label">TOTAL</span>
        <span
          class="value"
          [class.mm-amount-income]="store.periodTotals().netMinor >= 0"
          [class.mm-amount-expense]="store.periodTotals().netMinor < 0"
        >
          {{ store.formatMoney(store.periodTotals().netMinor, true) }}
        </span>
      </div>
    </div>
  `,
  styles: [`
    .summary-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      align-items: stretch;
      background: var(--mm-surface);
      border-bottom: 1px solid var(--mm-border);
      padding: 8px 12px 10px;
    }
    .summary-cell {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      padding: 7px 6px;
      border-radius: 12px;
      background: var(--mm-surface-elevated);
      border: 1px solid var(--mm-border);
      text-align: center;
      min-width: 0;
    }
    .summary-cell.pill-expense {
      background: color-mix(in srgb, var(--mm-expense) 6%, var(--mm-surface-elevated));
    }
    .summary-cell.pill-income {
      background: color-mix(in srgb, var(--mm-income) 6%, var(--mm-surface-elevated));
    }
    .label {
      font-size: 9.5px;
      letter-spacing: 0.08em;
      font-weight: 800;
      color: var(--mm-text-muted);
    }
    .value {
      font-size: clamp(12.5px, 3vw, 15px);
      font-weight: 800;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      transition: color 0.2s var(--mm-ease);
    }
  `]
})
export class SummaryStripComponent {
  readonly store = inject(FinanceStore);
}
