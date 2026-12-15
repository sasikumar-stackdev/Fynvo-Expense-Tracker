import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, EventEmitter, inject, Input, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonIcon, IonPopover, IonList, IonItem, IonLabel } from '@ionic/angular/standalone';
import { PeriodGranularity } from '@fynvo/shared';
import { BackNavigationService } from '../core/back-navigation.service';
import { FinanceStore } from '../core/finance.store';

@Component({
  selector: 'app-period-header',
  standalone: true,
  imports: [CommonModule, FormsModule, IonButton, IonIcon, IonPopover, IonList, IonItem, IonLabel],
  template: `
    <div class="period-bar">
      <ion-button fill="clear" size="small" (click)="store.shiftPeriod(-1)" [disabled]="isStaticPeriod()" aria-label="Previous period">
        <ion-icon slot="icon-only" name="chevron-back"></ion-icon>
      </ion-button>

      <button type="button" class="period-label-btn" id="period-granularity-trigger">
        <ion-icon name="calendar-outline"></ion-icon>
        <span>{{ store.periodLabel() }}</span>
        <span class="granularity-pill">{{ store.periodGranularity() | titlecase }}</span>
      </button>

      <div class="period-actions">
        @if (showClearPeriod) {
          <ion-button
            fill="clear"
            size="small"
            color="danger"
            class="clear-period-btn"
            (click)="clearPeriod.emit()"
            aria-label="Clear records for this period"
            title="Clear all records for this period"
          >
            <ion-icon slot="icon-only" name="trash-outline"></ion-icon>
          </ion-button>
        }
        <ion-button fill="clear" size="small" (click)="store.shiftPeriod(1)" [disabled]="isStaticPeriod()" aria-label="Next period">
          <ion-icon slot="icon-only" name="chevron-forward"></ion-icon>
        </ion-button>
      </div>
    </div>

    <ion-popover trigger="period-granularity-trigger" [dismissOnSelect]="false" #periodPopover>
      <ng-template>
        <ion-list lines="none">
          @for (opt of granularities; track opt.value) {
            <ion-item button (click)="selectGranularity(opt.value, periodPopover)">
              <ion-label>{{ opt.label }}</ion-label>
              @if (store.periodGranularity() === opt.value) {
                <ion-icon slot="end" name="checkmark" color="primary"></ion-icon>
              }
            </ion-item>
          }
        </ion-list>

        @if (showCustomPicker()) {
          <div class="custom-range-box">
            <label>From
              <input type="date" [ngModel]="customStart()" (ngModelChange)="customStart.set($event)" />
            </label>
            <label>To
              <input type="date" [ngModel]="customEnd()" (ngModelChange)="customEnd.set($event)" />
            </label>
            <ion-button expand="block" size="small" (click)="applyCustomRange(periodPopover)">Apply Range</ion-button>
          </div>
        }
      </ng-template>
    </ion-popover>
  `,
  styles: [`
    .period-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 10px;
      background: var(--mm-surface);
      border-bottom: 1px solid var(--mm-border);
    }
    .period-actions {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }
    .clear-period-btn {
      margin: 0;
      --padding-start: 6px;
      --padding-end: 6px;
    }
    .period-label-btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      max-width: calc(100% - 96px);
      background: var(--mm-surface-elevated);
      border: 1px solid var(--mm-border);
      color: var(--mm-text);
      font-size: clamp(12.5px, 3vw, 14px);
      font-weight: 700;
      cursor: pointer;
      padding: 6px 11px;
      border-radius: 999px;
      transition: transform 0.15s var(--mm-ease), border-color 0.15s var(--mm-ease);
    }
    .period-label-btn > span:first-of-type {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .period-label-btn:hover {
      border-color: var(--ion-color-primary);
      transform: translateY(-1px);
    }
    .granularity-pill {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 12px;
      background: var(--ion-color-primary);
      color: #ffffff;
    }
    .custom-range-box {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 12px;
      border-top: 1px solid var(--mm-border);
    }
    .custom-range-box label {
      display: flex;
      flex-direction: column;
      font-size: 12px;
      color: var(--mm-text-muted);
      gap: 4px;
    }
    .custom-range-box input {
      padding: 6px 8px;
      border: 1px solid var(--mm-border);
      border-radius: 8px;
      background: var(--mm-bg);
      color: var(--mm-text);
    }
  `]
})
export class PeriodHeaderComponent {
  readonly store = inject(FinanceStore);
  private readonly backNav = inject(BackNavigationService);
  private readonly elRef = inject(ElementRef<HTMLElement>);

  constructor() {
    const unregister = this.backNav.registerHandler(90, () => {
      if (this.elRef.nativeElement.closest('.ion-page-hidden')) return false;
      if (this.showCustomPicker()) {
        this.showCustomPicker.set(false);
        return true;
      }
      return false;
    });
    inject(DestroyRef).onDestroy(() => unregister());
  }
  @Input() showClearPeriod = false;
  @Output() readonly clearPeriod = new EventEmitter<void>();
  readonly showCustomPicker = signal(false);
  readonly customStart = signal(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10));
  readonly customEnd = signal(new Date().toISOString().slice(0, 10));

  readonly granularities: ReadonlyArray<{ value: PeriodGranularity; label: string }> = [
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'yearly', label: 'Yearly' },
    { value: 'all', label: 'All Time' },
    { value: 'custom', label: 'Custom Range' }
  ];

  isStaticPeriod(): boolean {
    const g = this.store.periodGranularity();
    return g === 'all' || g === 'custom';
  }

  async selectGranularity(value: PeriodGranularity, popover: IonPopover): Promise<void> {
    if (value === 'custom') {
      this.showCustomPicker.set(true);
      return;
    }
    this.showCustomPicker.set(false);
    this.store.setGranularity(value);
    await popover.dismiss();
  }

  async applyCustomRange(popover: IonPopover): Promise<void> {
    this.store.customRange.set({
      start: new Date(`${this.customStart()}T00:00:00`),
      end: new Date(`${this.customEnd()}T23:59:59`)
    });
    this.store.setGranularity('custom');
    this.showCustomPicker.set(false);
    await popover.dismiss();
  }
}
