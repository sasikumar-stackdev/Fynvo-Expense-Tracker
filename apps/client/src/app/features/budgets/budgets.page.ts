import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonMenuButton,
  IonModal,
  IonTitle,
  IonToolbar,
  ToastController
} from '@ionic/angular/standalone';
import {
  GOAL_POT_PRESETS,
  GoalPot,
  computeGoalPotProjection,
  minorToMajor,
  parseMajorToMinor
} from '@fynvo/shared';
import { BudgetProgressItem, FinanceStore } from '../../core/finance.store';
import { PeriodHeaderComponent } from '../../shared/period-header.component';
import { SafeSpendBannerComponent } from '../../shared/safe-spend-banner.component';

@Component({
  selector: 'app-budgets-page',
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
    PeriodHeaderComponent,
    SafeSpendBannerComponent
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-menu-button class="mm-mobile-only"></ion-menu-button>
        </ion-buttons>
        <ion-title>Budgets &amp; Goals</ion-title>
        <ion-buttons slot="end">
          @if (activeTab() === 'goals') {
            <ion-button (click)="openGoalModal()">
              <ion-icon slot="start" name="add"></ion-icon>
              New Goal
            </ion-button>
          }
        </ion-buttons>
      </ion-toolbar>
      @if (activeTab() === 'budgets') {
        <app-period-header></app-period-header>
      }
      <div class="seg-bar">
        <div class="pill-tabs" role="tablist">
          <button
            type="button"
            class="pill-tab"
            [class.active]="activeTab() === 'budgets'"
            (click)="activeTab.set('budgets')"
          >
            <ion-icon name="calculator-outline"></ion-icon>
            <span>Monthly Budgets</span>
          </button>
          <button
            type="button"
            class="pill-tab"
            [class.active]="activeTab() === 'goals'"
            (click)="activeTab.set('goals')"
          >
            <ion-icon name="flag-outline"></ion-icon>
            <span>Goal Pots</span>
            <span class="tab-count">{{ store.activeGoalPots().length }}</span>
          </button>
        </div>
      </div>
    </ion-header>

    <ion-content>
      <div class="page-wrap">
        <app-safe-spend-banner></app-safe-spend-banner>

        @if (activeTab() === 'budgets') {
          <div class="summary-grid">
            <div class="summary-tile mm-card">
              <span class="tile-label">Total Budgeted</span>
              <strong class="tile-val mm-num">{{ store.formatMoney(totalBudgetedMinor()) }}</strong>
            </div>
            <div class="summary-tile mm-card">
              <span class="tile-label">Spent on Budgets</span>
              <strong class="tile-val mm-num mm-amount-expense">{{ store.formatMoney(totalSpentOnBudgetedMinor()) }}</strong>
            </div>
            <div class="summary-tile mm-card">
              <span class="tile-label">Remaining</span>
              <strong
                class="tile-val mm-num"
                [class.mm-amount-income]="totalRemainingMinor() >= 0"
                [class.mm-amount-expense]="totalRemainingMinor() < 0"
              >
                {{ store.formatMoney(totalRemainingMinor()) }}
              </strong>
            </div>
          </div>

          <section>
            <h4 class="section-heading">Budgeted Categories ({{ budgetedItems().length }})</h4>
            @if (budgetedItems().length === 0) {
              <div class="empty-box mm-card mm-muted">
                No monthly budgets set for {{ store.activeMonthKey() }} yet. Pick a category below to set a limit.
              </div>
            } @else {
              <div class="cards-grid">
                @for (item of budgetedItems(); track item.category.id) {
                  <div class="budget-card mm-card mm-card-interactive">
                    <div class="card-top">
                      <div class="cat-dot" [style.background]="item.category.color">
                        <ion-icon [name]="item.category.icon"></ion-icon>
                      </div>
                      <div class="card-meta">
                        <strong>{{ item.category.name }}</strong>
                        <span class="mm-muted">
                          {{ store.formatMoney(item.spentMinor) }} / {{ store.formatMoney(item.limitMinor) }}
                        </span>
                      </div>
                      <button type="button" class="edit-pill-btn" (click)="openBudgetModal(item)">Edit</button>
                    </div>

                    <div class="progress-track">
                      <div
                        class="progress-fill"
                        [style.width.%]="Math.min(item.ratio * 100, 100)"
                        [class.warn]="item.ratio >= 0.8 && item.ratio <= 1"
                        [class.over]="item.ratio > 1"
                      ></div>
                    </div>

                    <div class="card-foot">
                      <span class="pct-pill" [class.pct-warn]="item.ratio >= 0.8 && item.ratio <= 1" [class.pct-over]="item.ratio > 1">
                        {{ (item.ratio * 100).toFixed(0) }}% used
                      </span>
                      <span
                        class="mm-num"
                        [class.mm-amount-income]="item.remainingMinor >= 0"
                        [class.mm-amount-expense]="item.remainingMinor < 0"
                      >
                        {{ item.remainingMinor >= 0 ? 'Left: ' : 'Over: ' }}{{ store.formatMoney(Math.abs(item.remainingMinor)) }}
                      </span>
                    </div>
                  </div>
                }
              </div>
            }
          </section>

          <section>
            <h4 class="section-heading">Not Budgeted Yet ({{ unbudgetedItems().length }})</h4>
            <div class="unbudgeted-list">
              @for (item of unbudgetedItems(); track item.category.id) {
                <div class="unbudgeted-row mm-card">
                  <div class="cat-dot" [style.background]="item.category.color">
                    <ion-icon [name]="item.category.icon"></ion-icon>
                  </div>
                  <div class="card-meta">
                    <strong>{{ item.category.name }}</strong>
                    <span class="mm-muted">Spent this month: {{ store.formatMoney(item.spentMinor) }}</span>
                  </div>
                  <ion-button size="small" fill="outline" (click)="openBudgetModal(item)">Set Limit</ion-button>
                </div>
              }
            </div>
          </section>
        } @else {
          <div class="summary-grid">
            <div class="summary-tile mm-card">
              <span class="tile-label">Saved in Pots</span>
              <strong class="tile-val mm-num mm-amount-income">{{ store.formatMoney(store.totalGoalSavedMinor()) }}</strong>
            </div>
            <div class="summary-tile mm-card">
              <span class="tile-label">Total Goal Target</span>
              <strong class="tile-val mm-num">{{ store.formatMoney(store.totalGoalTargetMinor()) }}</strong>
            </div>
            <div class="summary-tile mm-card">
              <span class="tile-label">Monthly Reserve</span>
              <strong class="tile-val mm-num">{{ store.formatMoney(totalMonthlyReserveMinor()) }}</strong>
            </div>
          </div>

          @if (goalCards().length === 0) {
            <div class="empty-hero mm-card">
              <div class="empty-hero-icon">
                <ion-icon name="rocket-outline"></ion-icon>
              </div>
              <h3>Save Faster with Goal Pots</h3>
              <p class="mm-muted">
                Set up buckets for your Emergency Fund, Vacation, New Bike, or Gadgets. Active monthly reserves automatically lock into Safe-to-Spend.
              </p>
              <ion-button (click)="openGoalModal()">
                <ion-icon slot="start" name="add"></ion-icon>
                Create First Goal Pot
              </ion-button>
            </div>
          } @else {
            <div class="cards-grid">
              @for (card of goalCards(); track card.pot.id) {
                <div class="goal-card mm-card">
                  <div
                    class="goal-card-banner"
                    [style.--pot-color]="card.pot.color"
                  >
                    <div class="goal-square-icon" [style.background]="card.pot.color">
                      <ion-icon [name]="card.pot.icon"></ion-icon>
                    </div>
                    <div class="goal-header-meta">
                      <div class="goal-title-line">
                        <strong>{{ card.pot.name }}</strong>
                        @if (card.proj.isCompleted) {
                          <span class="goal-chip chip-done">Reached</span>
                        } @else if (card.proj.paceStatus === 'behind') {
                          <span class="goal-chip chip-warn">Behind Pace</span>
                        } @else if (card.proj.paceStatus === 'on_pace') {
                          <span class="goal-chip chip-done">On Pace</span>
                        }
                      </div>
                      <span class="goal-subtitle mm-muted">
                        @if (card.proj.isCompleted) {
                          Target achieved!
                        } @else if (card.proj.requiredDailyMinor !== null && card.pot.targetDate) {
                          Need {{ store.formatMoney(card.proj.requiredDailyMinor) }}/day &middot; by {{ card.pot.targetDate }}
                        } @else if (card.proj.estimatedMonthsAtAutoSave !== null) {
                          ~{{ card.proj.estimatedMonthsAtAutoSave }} mo at {{ store.formatMoney(card.pot.monthlyAutoSaveMinor) }}/mo
                        } @else {
                          No deadline set
                        }
                      </span>
                    </div>
                    <button
                      type="button"
                      class="icon-ghost-btn"
                      (click)="openGoalModal(card.pot)"
                      aria-label="Edit goal"
                    >
                      <ion-icon name="create-outline"></ion-icon>
                    </button>
                  </div>

                  <div class="goal-stats-strip">
                    <div class="stat-cell">
                      <span class="mm-muted">Saved</span>
                      <strong class="mm-num">{{ store.formatMoney(card.pot.savedMinor) }}</strong>
                    </div>
                    <div class="stat-cell">
                      <span class="mm-muted">Target</span>
                      <strong class="mm-num">{{ store.formatMoney(card.pot.targetMinor) }}</strong>
                    </div>
                    <div class="stat-cell">
                      <span class="mm-muted">Remaining</span>
                      <strong class="mm-num">{{ store.formatMoney(card.proj.remainingMinor) }}</strong>
                    </div>
                  </div>

                  <div class="goal-progress-block">
                    <div class="progress-track thick">
                      <div
                        class="progress-fill"
                        [style.width.%]="Math.min(card.proj.progressRatio * 100, 100)"
                        [style.background]="card.proj.paceStatus === 'behind' ? '#d97706' : card.pot.color"
                      ></div>
                    </div>
                    <div class="card-foot">
                      <span class="mm-num">{{ (card.proj.progressRatio * 100).toFixed(0) }}% complete</span>
                      @if (card.pot.monthlyAutoSaveMinor > 0) {
                        <span class="reserve-badge mm-num">{{ store.formatMoney(card.pot.monthlyAutoSaveMinor) }}/mo reserve</span>
                      }
                    </div>
                  </div>

                  <div class="goal-btn-footer">
                    <button
                      type="button"
                      class="pot-primary-btn"
                      [style.--pot-color]="card.pot.color"
                      (click)="openContributeModal(card.pot, 'deposit')"
                    >
                      <ion-icon name="add"></ion-icon>
                      <span>Add Money</span>
                    </button>
                    <button
                      type="button"
                      class="pot-secondary-btn"
                      [disabled]="card.pot.savedMinor <= 0"
                      (click)="openContributeModal(card.pot, 'withdraw')"
                    >
                      <ion-icon name="remove-outline"></ion-icon>
                      <span>Withdraw</span>
                    </button>
                  </div>
                </div>
              }
            </div>
          }

          @if (store.archivedGoalPots().length > 0) {
            <section>
              <h4 class="section-heading">Archived Goal Pots ({{ store.archivedGoalPots().length }})</h4>
              <div class="unbudgeted-list">
                @for (pot of store.archivedGoalPots(); track pot.id) {
                  <div class="unbudgeted-row mm-card">
                    <div class="cat-dot" [style.background]="pot.color">
                      <ion-icon [name]="pot.icon"></ion-icon>
                    </div>
                    <div class="card-meta">
                      <strong>{{ pot.name }}</strong>
                      <span class="mm-muted">{{ store.formatMoney(pot.savedMinor) }} / {{ store.formatMoney(pot.targetMinor) }}</span>
                    </div>
                    <ion-button size="small" fill="outline" (click)="restoreGoal(pot)">Restore</ion-button>
                  </div>
                }
              </div>
            </section>
          }
        }
      </div>

      <!-- Monthly Budget Modal -->
      <ion-modal [isOpen]="modalOpen()" (didDismiss)="modalOpen.set(false)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start">
                <ion-button (click)="modalOpen.set(false)">Cancel</ion-button>
              </ion-buttons>
              <ion-title>{{ selectedItem()?.category?.name }} Budget</ion-title>
              <ion-buttons slot="end">
                <ion-button strong="true" (click)="saveBudget()">Save</ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <div class="form-stack">
              <div class="field-card mm-card">
                <label class="field-lbl">Monthly Limit for {{ store.activeMonthKey() }} ({{ store.settings().currencySymbol }})
                  <input type="number" min="0" step="0.01" class="mm-input" [ngModel]="limitInput()" (ngModelChange)="limitInput.set($event)" />
                </label>
                <p class="mm-muted helper-txt">Set to 0 to remove the budget limit for this category.</p>
              </div>
              @if (selectedItem()?.limitMinor) {
                <ion-button fill="outline" color="danger" (click)="removeBudget()">Remove Budget</ion-button>
              }
            </div>
          </ion-content>
        </ng-template>
      </ion-modal>

      <!-- Create / Edit Goal Pot Modal -->
      <ion-modal [isOpen]="goalModalOpen()" (didDismiss)="goalModalOpen.set(false)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start">
                <ion-button (click)="goalModalOpen.set(false)">Cancel</ion-button>
              </ion-buttons>
              <ion-title>{{ editingGoal() ? 'Edit Goal Pot' : 'New Goal Pot' }}</ion-title>
              <ion-buttons slot="end">
                <ion-button strong="true" (click)="saveGoal()">Save</ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <div class="form-stack">
              <div class="field-card mm-card">
                <label class="field-lbl">Goal Name
                  <input type="text" class="mm-input" placeholder="e.g. Emergency Fund, Goa Trip" [ngModel]="goalName()" (ngModelChange)="goalName.set($event)" />
                </label>

                <div class="preset-block">
                  <span class="field-caption">Theme &amp; Icon</span>
                  <div class="preset-grid">
                    @for (preset of goalPresets; track preset.label) {
                      <button
                        type="button"
                        class="preset-chip"
                        [class.active]="goalIcon() === preset.icon && goalColor() === preset.color"
                        (click)="selectPreset(preset.icon, preset.color)"
                      >
                        <span class="preset-dot" [style.background]="preset.color">
                          <ion-icon [name]="preset.icon"></ion-icon>
                        </span>
                        <span>{{ preset.label }}</span>
                      </button>
                    }
                  </div>
                </div>
              </div>

              <div class="field-card mm-card">
                <label class="field-lbl">Target Amount ({{ store.settings().currencySymbol }})
                  <input type="number" min="1" step="1" class="mm-input" [ngModel]="goalTargetInput()" (ngModelChange)="goalTargetInput.set($event)" />
                </label>

                @if (!editingGoal()) {
                  <label class="field-lbl">Starting Saved Amount ({{ store.settings().currencySymbol }})
                    <input type="number" min="0" step="1" class="mm-input" [ngModel]="goalSavedInput()" (ngModelChange)="goalSavedInput.set($event)" />
                  </label>
                }

                <label class="field-lbl">Monthly Auto-Reserve for Safe-to-Spend ({{ store.settings().currencySymbol }})
                  <input type="number" min="0" step="1" class="mm-input" [ngModel]="goalMonthlyReserveInput()" (ngModelChange)="goalMonthlyReserveInput.set($event)" />
                  <span class="mm-muted helper-txt">Reserved monthly from your Safe-to-Spend daily allowance (0 = manual).</span>
                </label>

                @if (goalPreviewText()) {
                  <div class="preview-pill">
                    <ion-icon name="sparkles-outline"></ion-icon>
                    <span>{{ goalPreviewText() }}</span>
                  </div>
                }
              </div>

              <div class="field-card mm-card">
                <label class="field-lbl">Target Date (Optional)
                  <input type="date" class="mm-input" [ngModel]="goalTargetDate()" (ngModelChange)="goalTargetDate.set($event)" />
                </label>

                <label class="field-lbl">Linked Savings Account (Optional)
                  <select class="mm-input" [ngModel]="goalLinkedAccountId() ?? ''" (ngModelChange)="goalLinkedAccountId.set($event || null)">
                    <option value="">Virtual Pot Only</option>
                    @for (acc of store.activeAccounts(); track acc.id) {
                      <option [value]="acc.id">{{ acc.name }}</option>
                    }
                  </select>
                </label>
              </div>

              @if (editingGoal()) {
                <div class="modal-danger-row">
                  <ion-button fill="outline" (click)="archiveGoal(editingGoal()!)">Archive Pot</ion-button>
                  <ion-button fill="outline" color="danger" (click)="deleteGoal(editingGoal()!)">Delete</ion-button>
                </div>
              }
            </div>
          </ion-content>
        </ng-template>
      </ion-modal>

      <!-- Contribute / Withdraw Modal -->
      <ion-modal [isOpen]="contributeModalOpen()" (didDismiss)="contributeModalOpen.set(false)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start">
                <ion-button (click)="contributeModalOpen.set(false)">Cancel</ion-button>
              </ion-buttons>
              <ion-title>{{ contributeMode() === 'deposit' ? 'Add to' : 'Withdraw from' }} {{ activeContribPot()?.name }}</ion-title>
              <ion-buttons slot="end">
                <ion-button strong="true" (click)="submitContribution()">Apply</ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <div class="form-stack">
              <div class="field-card mm-card">
                <div class="quick-amt-row">
                  @for (amt of quickAmounts; track amt) {
                    <button
                      type="button"
                      class="quick-amt-chip"
                      [class.selected]="contributeAmountInput() === amt"
                      (click)="contributeAmountInput.set(amt)"
                    >
                      {{ store.settings().currencySymbol }}{{ amt }}
                    </button>
                  }
                </div>

                <label class="field-lbl">Amount ({{ store.settings().currencySymbol }})
                  <input type="number" min="1" step="1" class="mm-input" [ngModel]="contributeAmountInput()" (ngModelChange)="contributeAmountInput.set($event)" />
                </label>

                <label class="field-lbl">Note (Optional)
                  <input type="text" class="mm-input" placeholder="Monthly saving" [ngModel]="contributeNote()" (ngModelChange)="contributeNote.set($event)" />
                </label>

                @if (activeContribPot()?.linkedAccountId) {
                  <label class="field-lbl">Record Account Transfer (Optional)
                    <select class="mm-input" [ngModel]="contributeSourceAccountId() ?? ''" (ngModelChange)="contributeSourceAccountId.set($event || null)">
                      <option value="">Pot balance only (no account transfer)</option>
                      @for (acc of store.activeAccounts(); track acc.id) {
                        @if (acc.id !== activeContribPot()?.linkedAccountId) {
                          <option [value]="acc.id">Transfer with {{ acc.name }}</option>
                        }
                      }
                    </select>
                  </label>
                }
              </div>

              @if ((activeContribPot()?.contributions?.length ?? 0) > 0) {
                <div class="field-card mm-card contrib-history">
                  <span class="field-caption">Recent Activity</span>
                  @for (c of activeContribPot()!.contributions.slice(0, 5); track c.id) {
                    <div class="contrib-row">
                      <span>{{ c.note }}</span>
                      <strong class="mm-num" [class.mm-amount-income]="c.amountMinor > 0" [class.mm-amount-expense]="c.amountMinor < 0">
                        {{ c.amountMinor > 0 ? '+' : '−' }}{{ store.formatMoney(Math.abs(c.amountMinor)) }}
                      </strong>
                    </div>
                  }
                </div>
              }
            </div>
          </ion-content>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
  styles: [`
    .seg-bar {
      padding: 8px 14px 10px;
      background: var(--mm-surface);
      border-bottom: 1px solid var(--mm-border);
    }
    .pill-tabs {
      max-width: 1080px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 4px;
      border-radius: 14px;
      background: var(--mm-bg);
      border: 1px solid var(--mm-border);
    }
    .pill-tab {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      padding: 8px 12px;
      border-radius: 10px;
      border: none;
      background: transparent;
      color: var(--mm-text-muted);
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.16s var(--mm-ease);
    }
    .pill-tab.active {
      background: var(--mm-surface);
      color: var(--mm-text);
      box-shadow: var(--mm-shadow-sm);
    }
    .tab-count {
      font-size: 11px;
      font-weight: 800;
      padding: 1px 7px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 14%, transparent);
      color: var(--mm-accent-readable);
    }
    .page-wrap {
      max-width: 1080px;
      margin: 0 auto;
      padding: clamp(12px, 2vw, 18px) clamp(10px, 2.2vw, 18px) 36px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
      gap: 10px;
    }
    .summary-tile {
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      background: var(--mm-surface);
    }
    .tile-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--mm-text-muted);
    }
    .tile-val {
      font-size: 19px;
      font-weight: 800;
    }
    .section-heading {
      margin: 0 0 10px;
      font-size: 13px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--mm-text-muted);
    }
    .empty-box {
      padding: 20px;
      text-align: center;
    }
    .empty-hero {
      padding: 26px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .empty-hero-icon {
      width: 54px;
      height: 54px;
      border-radius: 16px;
      background: color-mix(in srgb, var(--ion-color-primary) 13%, transparent);
      color: var(--mm-accent-readable);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 26px;
    }
    .empty-hero h3 {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
    }
    .empty-hero p {
      margin: 0 0 6px;
      max-width: 440px;
      font-size: 13px;
      line-height: 1.45;
    }
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 305px), 1fr));
      gap: 12px;
    }
    .budget-card {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card-top, .unbudgeted-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .edit-pill-btn {
      padding: 5px 11px;
      border-radius: 999px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .goal-card {
      overflow: hidden;
      display: flex;
      flex-direction: column;
      border-radius: 18px;
    }
    .goal-card-banner {
      padding: 14px;
      display: flex;
      align-items: center;
      gap: 11px;
      background: linear-gradient(
        135deg,
        color-mix(in srgb, var(--pot-color, #1b6b46) 11%, var(--mm-surface)) 0%,
        var(--mm-surface) 100%
      );
      border-bottom: 1px solid var(--mm-border);
    }
    .goal-square-icon {
      width: 42px;
      height: 42px;
      border-radius: 13px;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      flex-shrink: 0;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.14);
    }
    .goal-header-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .goal-title-line {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 15px;
    }
    .goal-subtitle {
      font-size: 12px;
    }
    .icon-ghost-btn {
      width: 32px;
      height: 32px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .goal-chip {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      padding: 2px 7px;
      border-radius: 999px;
    }
    .chip-done {
      background: color-mix(in srgb, var(--mm-income) 15%, transparent);
      color: var(--mm-income);
    }
    .chip-warn {
      background: rgba(217, 119, 6, 0.16);
      color: #b45309;
    }
    :host-context(.ion-palette-dark) .chip-warn {
      color: #fbbf24;
    }
    .goal-stats-strip {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      padding: 12px 14px 4px;
    }
    .stat-cell {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .stat-cell span {
      font-size: 11px;
    }
    .stat-cell strong {
      font-size: 14px;
      font-weight: 700;
    }
    .goal-progress-block {
      padding: 8px 14px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .reserve-badge {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--mm-surface-elevated);
      border: 1px solid var(--mm-border);
      color: var(--mm-text-muted);
    }
    .goal-btn-footer {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      padding: 0 14px 14px;
    }
    .pot-primary-btn,
    .pot-secondary-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 9px 12px;
      border-radius: 11px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.12s var(--mm-ease), opacity 0.12s var(--mm-ease);
    }
    .pot-primary-btn {
      border: 1px solid color-mix(in srgb, var(--pot-color, #1b6b46) 35%, transparent);
      background: color-mix(in srgb, var(--pot-color, #1b6b46) 15%, var(--mm-surface));
      color: var(--mm-text);
    }
    .pot-secondary-btn {
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
    }
    .pot-secondary-btn:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .unbudgeted-list {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 285px), 1fr));
      gap: 10px;
    }
    .unbudgeted-row {
      padding: 12px 14px;
    }
    .cat-dot {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      flex-shrink: 0;
    }
    .card-meta {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 14px;
      min-width: 0;
    }
    .card-meta span {
      font-size: 12px;
    }
    .progress-track {
      height: 8px;
      border-radius: 999px;
      background: var(--mm-bg);
      overflow: hidden;
    }
    .progress-track.thick {
      height: 10px;
    }
    .progress-fill {
      height: 100%;
      background: var(--mm-income);
      border-radius: 999px;
      transition: width 0.45s var(--mm-ease);
    }
    .progress-fill.warn {
      background: var(--ion-color-warning);
    }
    .progress-fill.over {
      background: var(--mm-expense);
    }
    .card-foot {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      font-weight: 600;
    }
    .pct-pill {
      padding: 2px 8px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--mm-income) 13%, transparent);
      color: var(--mm-income);
      font-size: 11px;
      font-weight: 700;
    }
    .pct-pill.pct-warn {
      background: rgba(217, 119, 6, 0.16);
      color: #b45309;
    }
    :host-context(.ion-palette-dark) .pct-pill.pct-warn {
      color: #fbbf24;
    }
    .pct-pill.pct-over {
      background: color-mix(in srgb, var(--mm-expense) 14%, transparent);
      color: var(--mm-expense);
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
    .field-lbl {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 13px;
      font-weight: 700;
    }
    .field-caption {
      display: block;
      font-size: 13px;
      font-weight: 700;
      margin-bottom: 6px;
    }
    .helper-txt {
      font-size: 12px;
      font-weight: 400;
      margin: 0;
    }
    .mm-input {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 15px;
    }
    .preset-block {
      margin-top: 2px;
    }
    .preset-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(105px, 1fr));
      gap: 8px;
    }
    .preset-chip {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .preset-chip.active {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 13%, var(--mm-surface));
    }
    .preset-dot {
      width: 24px;
      height: 24px;
      border-radius: 8px;
      color: #fff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      flex-shrink: 0;
    }
    .preview-pill {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 9px 12px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--ion-color-primary) 10%, var(--mm-surface-elevated));
      color: var(--mm-accent-readable);
      font-size: 12px;
      font-weight: 700;
    }
    .modal-danger-row {
      display: flex;
      gap: 10px;
      justify-content: flex-end;
    }
    .quick-amt-row {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .quick-amt-chip {
      padding: 7px 13px;
      border-radius: 999px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .quick-amt-chip.selected {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 14%, var(--mm-surface));
      color: var(--mm-accent-readable);
    }
    .contrib-history {
      gap: 8px;
    }
    .contrib-row {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
    }
  `]
})
export class BudgetsPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly toastCtrl = inject(ToastController);
  readonly store = inject(FinanceStore);
  readonly Math = Math;
  readonly goalPresets = GOAL_POT_PRESETS;
  readonly quickAmounts = [500, 1000, 2000, 5000];

  readonly activeTab = signal<'budgets' | 'goals'>('budgets');

  readonly modalOpen = signal(false);
  readonly selectedItem = signal<BudgetProgressItem | null>(null);
  readonly limitInput = signal<number>(0);

  readonly goalModalOpen = signal(false);
  readonly editingGoal = signal<GoalPot | null>(null);
  readonly goalName = signal('');
  readonly goalIcon = signal(GOAL_POT_PRESETS[0]!.icon);
  readonly goalColor = signal(GOAL_POT_PRESETS[0]!.color);
  readonly goalTargetInput = signal<number>(10000);
  readonly goalSavedInput = signal<number>(0);
  readonly goalMonthlyReserveInput = signal<number>(1000);
  readonly goalTargetDate = signal<string>('');
  readonly goalLinkedAccountId = signal<string | null>(null);

  readonly contributeModalOpen = signal(false);
  readonly contributeMode = signal<'deposit' | 'withdraw'>('deposit');
  readonly activeContribPot = signal<GoalPot | null>(null);
  readonly contributeAmountInput = signal<number>(1000);
  readonly contributeNote = signal('');
  readonly contributeSourceAccountId = signal<string | null>(null);

  readonly budgetedItems = computed(() => this.store.budgetProgress().filter((b) => b.limitMinor > 0));
  readonly unbudgetedItems = computed(() => this.store.budgetProgress().filter((b) => b.limitMinor <= 0));

  readonly totalBudgetedMinor = computed(() =>
    this.budgetedItems().reduce((sum, item) => sum + item.limitMinor, 0)
  );
  readonly totalSpentOnBudgetedMinor = computed(() =>
    this.budgetedItems().reduce((sum, item) => sum + item.spentMinor, 0)
  );
  readonly totalRemainingMinor = computed(() => this.totalBudgetedMinor() - this.totalSpentOnBudgetedMinor());

  readonly goalCards = computed(() => {
    const now = new Date();
    return this.store.activeGoalPots().map((pot) => ({
      pot,
      proj: computeGoalPotProjection(pot, now)
    }));
  });

  readonly totalMonthlyReserveMinor = computed(() =>
    this.store.activeGoalPots()
      .filter((g) => g.savedMinor < g.targetMinor)
      .reduce((sum, g) => sum + g.monthlyAutoSaveMinor, 0)
  );

  readonly goalPreviewText = computed(() => {
    const dec = this.store.settings().decimalPlaces;
    const target = parseMajorToMinor(this.goalTargetInput() || 0, dec);
    const saved = this.editingGoal()
      ? this.editingGoal()!.savedMinor
      : parseMajorToMinor(this.goalSavedInput() || 0, dec);
    const reserve = parseMajorToMinor(this.goalMonthlyReserveInput() || 0, dec);
    const remaining = Math.max(0, target - saved);
    if (target <= 0 || remaining <= 0) return '';
    if (reserve > 0) {
      const months = Math.ceil(remaining / reserve);
      return `At ${this.store.formatMoney(reserve)}/mo reserve, you'll reach this goal in ~${months} month${months === 1 ? '' : 's'}.`;
    }
    return '';
  });

  ngOnInit(): void {
    this.route.queryParams.subscribe((params) => {
      if (params['tab'] === 'goals') {
        this.activeTab.set('goals');
      }
    });
  }

  openBudgetModal(item: BudgetProgressItem): void {
    this.selectedItem.set(item);
    this.limitInput.set(
      item.limitMinor > 0 ? minorToMajor(item.limitMinor, this.store.settings().decimalPlaces) : 0
    );
    this.modalOpen.set(true);
  }

  async saveBudget(): Promise<void> {
    const item = this.selectedItem();
    if (!item) return;
    const limitMinor = parseMajorToMinor(this.limitInput(), this.store.settings().decimalPlaces);
    await this.store.setBudget(item.category.id, this.store.activeMonthKey(), limitMinor);
    this.modalOpen.set(false);
  }

  async removeBudget(): Promise<void> {
    const item = this.selectedItem();
    if (!item) return;
    await this.store.setBudget(item.category.id, this.store.activeMonthKey(), 0);
    this.modalOpen.set(false);
  }

  openGoalModal(pot?: GoalPot): void {
    const dec = this.store.settings().decimalPlaces;
    if (pot) {
      this.editingGoal.set(pot);
      this.goalName.set(pot.name);
      this.goalIcon.set(pot.icon);
      this.goalColor.set(pot.color);
      this.goalTargetInput.set(minorToMajor(pot.targetMinor, dec));
      this.goalSavedInput.set(minorToMajor(pot.savedMinor, dec));
      this.goalMonthlyReserveInput.set(minorToMajor(pot.monthlyAutoSaveMinor, dec));
      this.goalTargetDate.set(pot.targetDate ?? '');
      this.goalLinkedAccountId.set(pot.linkedAccountId);
    } else {
      this.editingGoal.set(null);
      this.goalName.set('');
      this.goalIcon.set(GOAL_POT_PRESETS[0]!.icon);
      this.goalColor.set(GOAL_POT_PRESETS[0]!.color);
      this.goalTargetInput.set(10000);
      this.goalSavedInput.set(0);
      this.goalMonthlyReserveInput.set(1000);
      this.goalTargetDate.set('');
      this.goalLinkedAccountId.set(null);
    }
    this.goalModalOpen.set(true);
  }

  selectPreset(icon: string, color: string): void {
    this.goalIcon.set(icon);
    this.goalColor.set(color);
  }

  async saveGoal(): Promise<void> {
    const name = this.goalName().trim();
    const dec = this.store.settings().decimalPlaces;
    const targetMinor = parseMajorToMinor(this.goalTargetInput(), dec);
    if (!name || targetMinor <= 0) {
      const t = await this.toastCtrl.create({ message: 'Enter goal name and positive target amount.', duration: 2000 });
      await t.present();
      return;
    }
    const existing = this.editingGoal();
    await this.store.saveGoalPot({
      id: existing?.id,
      name,
      icon: this.goalIcon(),
      color: this.goalColor(),
      targetMinor,
      ...(existing ? {} : { savedMinor: parseMajorToMinor(this.goalSavedInput() || 0, dec) }),
      monthlyAutoSaveMinor: parseMajorToMinor(this.goalMonthlyReserveInput() || 0, dec),
      targetDate: this.goalTargetDate().trim() || null,
      linkedAccountId: this.goalLinkedAccountId()
    });
    this.goalModalOpen.set(false);
  }

  async archiveGoal(pot: GoalPot): Promise<void> {
    await this.store.saveGoalPot({ ...pot, isArchived: true });
    this.goalModalOpen.set(false);
  }

  async restoreGoal(pot: GoalPot): Promise<void> {
    await this.store.saveGoalPot({ ...pot, isArchived: false });
  }

  async deleteGoal(pot: GoalPot): Promise<void> {
    await this.store.deleteGoalPot(pot.id);
    this.goalModalOpen.set(false);
  }

  openContributeModal(pot: GoalPot, mode: 'deposit' | 'withdraw'): void {
    const dec = this.store.settings().decimalPlaces;
    this.activeContribPot.set(pot);
    this.contributeMode.set(mode);
    const defaultAmt =
      mode === 'deposit' && pot.monthlyAutoSaveMinor > 0
        ? minorToMajor(pot.monthlyAutoSaveMinor, dec)
        : 1000;
    this.contributeAmountInput.set(defaultAmt);
    this.contributeNote.set('');
    this.contributeSourceAccountId.set(null);
    this.contributeModalOpen.set(true);
  }

  async submitContribution(): Promise<void> {
    const pot = this.activeContribPot();
    if (!pot) return;
    const dec = this.store.settings().decimalPlaces;
    const absMinor = parseMajorToMinor(this.contributeAmountInput(), dec);
    if (absMinor <= 0) return;

    const signedMinor = this.contributeMode() === 'deposit' ? absMinor : -absMinor;
    await this.store.contributeToGoalPot({
      potId: pot.id,
      amountMinor: signedMinor,
      note: this.contributeNote(),
      accountId: this.contributeSourceAccountId(),
      recordTransferToAccountId: pot.linkedAccountId
    });
    this.contributeModalOpen.set(false);
  }
}
