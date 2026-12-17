import { CommonModule } from '@angular/common';
import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  AlertController,
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonFab,
  IonFabButton,
  IonHeader,
  IonIcon,
  IonMenuButton,
  IonSearchbar,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
  ModalController,
  ToastController
} from '@ionic/angular/standalone';
import {
  CapturedDraft,
  computeLineItemsTotalMinor,
  shouldAutoSyncLineItems,
  SplitExpense,
  Transaction,
  TransactionLineItem,
  TransactionType
} from '@fynvo/shared';
import { BackNavigationService } from '../../core/back-navigation.service';
import { FinanceStore } from '../../core/finance.store';
import { createUuid } from '../../core/seed';
import { ClearConfirmDialogComponent } from '../../shared/clear-confirm-dialog.component';
import { ItemBreakdownEditorComponent } from '../../shared/item-breakdown-editor.component';
import { PeriodHeaderComponent } from '../../shared/period-header.component';
import { SafeSpendBannerComponent } from '../../shared/safe-spend-banner.component';
import { SummaryStripComponent } from '../../shared/summary-strip.component';
import { SplitExpenseModalComponent } from '../splits/split-expense-modal.component';
import { RecurringModalComponent } from '../recurring/recurring-modal.component';
import { TransactionModalComponent } from '../transaction-modal/transaction-modal.component';
import { RecordDetailModalComponent } from './record-detail-modal.component';

interface DayGroup {
  dateKey: string;
  label: string;
  netMinor: number;
  items: Transaction[];
}

@Component({
  selector: 'app-records-page',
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
    IonCheckbox,
    IonIcon,
    IonContent,
    IonSearchbar,
    IonSelect,
    IonSelectOption,
    IonFab,
    IonFabButton,
    PeriodHeaderComponent,
    SummaryStripComponent,
    SafeSpendBannerComponent,
    ItemBreakdownEditorComponent
  ],
  template: `
    <ion-header>
      @if (selectionMode()) {
        <ion-toolbar class="selection-toolbar">
          <div class="sel-bar-inner">
            <div class="sel-bar-left">
              <button
                type="button"
                class="sel-close-pill"
                (click)="exitSelectionMode()"
                aria-label="Cancel selection"
                title="Cancel selection"
              >
                <ion-icon name="close"></ion-icon>
              </button>
              <div class="sel-count-copy">
                <span class="sel-count-num">{{ selectedCount() }} selected</span>
                @if (selectedCount() > 0) {
                  <span
                    class="sel-count-net mm-num"
                    [class.mm-amount-income]="selectedNetMinor() > 0"
                    [class.mm-amount-expense]="selectedNetMinor() < 0"
                  >
                    {{ store.formatMoney(selectedNetMinor(), true) }}
                  </span>
                }
              </div>
            </div>

            <div class="sel-bar-actions">
              <button
                type="button"
                class="sel-all-pill"
                (click)="toggleSelectAllVisible()"
              >
                <ion-icon [name]="allVisibleSelected() ? 'close-circle-outline' : 'checkmark-done-outline'"></ion-icon>
                <span>{{ allVisibleSelected() ? 'Clear' : 'Select All' }}</span>
              </button>
              <button
                type="button"
                class="sel-delete-pill"
                [disabled]="selectedCount() === 0"
                (click)="confirmDeleteSelected()"
                aria-label="Delete selected records"
              >
                <ion-icon name="trash-outline"></ion-icon>
                <span>Delete</span>
              </button>
            </div>
          </div>
        </ion-toolbar>
      } @else {
        <ion-toolbar>
          <ion-buttons slot="start">
            <ion-menu-button class="mm-mobile-only"></ion-menu-button>
          </ion-buttons>
          <ion-title>Records</ion-title>
          <ion-buttons slot="end">
            <ion-button (click)="openRecurringModal()" aria-label="Recurring rules" title="Recurring rules">
              <ion-icon slot="icon-only" name="repeat-outline"></ion-icon>
            </ion-button>
            <ion-button
              (click)="enterSelectionMode()"
              [disabled]="store.filteredPeriodTransactions().length === 0"
              aria-label="Select multiple records"
              title="Select multiple records"
            >
              <ion-icon slot="icon-only" name="checkmark-circle-outline"></ion-icon>
            </ion-button>
            <ion-button (click)="toggleSearch()" aria-label="Search records">
              <ion-icon slot="icon-only" name="search-outline"></ion-icon>
            </ion-button>
            <ion-button (click)="showFilters.set(!showFilters())" aria-label="Filter records">
              <ion-icon slot="icon-only" name="filter-outline"></ion-icon>
            </ion-button>
            <ion-button class="mm-desktop-only" (click)="openNewModal()">
              <ion-icon slot="start" name="add"></ion-icon>
              Add Record
            </ion-button>
          </ion-buttons>
        </ion-toolbar>
      }
      <app-period-header
        [showClearPeriod]="!selectionMode() && store.periodTransactions().length > 0"
        (clearPeriod)="confirmClearPeriod()"
      ></app-period-header>
      <app-summary-strip></app-summary-strip>
    </ion-header>

    <ion-content>
      <div class="records-container">
        @if (showSearch()) {
          <div class="search-wrap">
            <ion-searchbar
              placeholder="Search note, category, account or amount..."
              [ngModel]="store.searchQuery()"
              (ngModelChange)="store.searchQuery.set($event ?? '')"
            ></ion-searchbar>
          </div>
        }

        @if (!selectionMode()) {
          <app-safe-spend-banner [compact]="true"></app-safe-spend-banner>
        }

        @if (showFilters()) {
          <div class="filter-bar mm-card">
            <ion-select
              label="Type"
              labelPlacement="stacked"
              [ngModel]="store.filterType() ?? ''"
              (ngModelChange)="setFilterType($event)"
            >
              <ion-select-option value="">All Types</ion-select-option>
              <ion-select-option value="expense">Expense</ion-select-option>
              <ion-select-option value="income">Income</ion-select-option>
              <ion-select-option value="transfer">Transfer</ion-select-option>
            </ion-select>

            <ion-select
              label="Account"
              labelPlacement="stacked"
              [ngModel]="store.filterAccountId() ?? ''"
              (ngModelChange)="store.filterAccountId.set($event || null)"
            >
              <ion-select-option value="">All Accounts</ion-select-option>
              @for (acc of store.activeAccounts(); track acc.id) {
                <ion-select-option [value]="acc.id">{{ acc.name }}</ion-select-option>
              }
            </ion-select>

            <ion-select
              label="Category"
              labelPlacement="stacked"
              [ngModel]="store.filterCategoryId() ?? ''"
              (ngModelChange)="store.filterCategoryId.set($event || null)"
            >
              <ion-select-option value="">All Categories</ion-select-option>
              @for (cat of store.activeCategories(); track cat.id) {
                <ion-select-option [value]="cat.id">{{ cat.name }}</ion-select-option>
              }
            </ion-select>

            <button
              type="button"
              class="split-filter-pill"
              [class.active]="store.filterSplitOnly()"
              (click)="store.filterSplitOnly.set(!store.filterSplitOnly())"
            >
              <ion-icon name="people-outline"></ion-icon>
              <span>Splitwise Only</span>
            </button>

            <ion-button fill="clear" size="small" (click)="store.resetFilters()">Clear Filters</ion-button>
          </div>
        }

        @if (store.filterSplitOnly()) {
          <div class="split-active-bar mm-card">
            <span>Showing <strong>Splitwise-linked</strong> records</span>
            <div class="split-active-actions">
              <button type="button" class="sel-hint-link" (click)="openSplitsTab()">Manage Splits</button>
              <button type="button" class="sel-hint-link" (click)="store.filterSplitOnly.set(false)">Show All</button>
            </div>
          </div>
        }

        <div class="records-split">
          <div class="ledger-column">
            @if (store.pendingDrafts().length > 0) {
              <div class="pending-card mm-card">
                <div class="pending-header">
                  <div>
                    <strong>Pending Auto-Captured ({{ store.pendingDrafts().length }})</strong>
                    <span class="mm-muted">Review & approve before adding to ledger</span>
                  </div>
                  <ion-button size="small" (click)="store.approveAllDrafts()">Approve All</ion-button>
                </div>

                <div class="pending-list">
                  @for (draft of store.pendingDrafts(); track draft.id) {
                    <div class="pending-row">
                      <div class="tx-icon" [style.background]="getDraftColor(draft)">
                        <ion-icon [name]="getDraftIcon(draft)"></ion-icon>
                      </div>
                      <div class="tx-meta">
                        <div class="tx-title">{{ draft.merchant }} • <span class="source-tag">{{ draft.source }}</span></div>
                        <div class="tx-subtitle mm-muted">
                          {{ getAccountName(draft.accountId) }} • {{ draft.note }}
                        </div>
                      </div>
                      <span
                        class="tx-amount"
                        [class.mm-amount-income]="draft.type === 'income'"
                        [class.mm-amount-expense]="draft.type === 'expense'"
                      >
                        {{ draft.type === 'income' ? '+' : '-' }}{{ store.formatMoney(draft.amountMinor) }}
                      </span>
                      <div class="pending-btns">
                        <ion-button size="small" fill="solid" color="success" (click)="store.approveDraft(draft.id)" aria-label="Approve draft">
                          <ion-icon slot="icon-only" name="checkmark"></ion-icon>
                        </ion-button>
                        <ion-button size="small" fill="outline" (click)="editDraft(draft)" aria-label="Edit draft">
                          <ion-icon slot="icon-only" name="create-outline"></ion-icon>
                        </ion-button>
                        <ion-button size="small" fill="clear" color="danger" (click)="store.dismissDraft(draft.id)" aria-label="Dismiss draft">
                          <ion-icon slot="icon-only" name="close"></ion-icon>
                        </ion-button>
                      </div>
                    </div>
                  }
                </div>
              </div>
            }

            @if (groupedDays().length === 0) {
              <div class="empty-state mm-card">
                <div class="empty-badge">
                  <ion-icon name="receipt-outline"></ion-icon>
                </div>
                <h3>No records for this period</h3>
                <p class="mm-muted">Start logging daily expenses, income, or transfers with the built-in calculator.</p>
                <div class="quick-actions-row">
                  <ion-button color="danger" (click)="openNewModal('expense')">
                    <ion-icon slot="start" name="remove-outline"></ion-icon>
                    Add Expense
                  </ion-button>
                  <ion-button color="success" (click)="openNewModal('income')">
                    <ion-icon slot="start" name="add"></ion-icon>
                    Add Income
                  </ion-button>
                  <ion-button fill="outline" (click)="openNewModal('transfer')">
                    <ion-icon slot="start" name="swap-horizontal-outline"></ion-icon>
                    Transfer
                  </ion-button>
                </div>
              </div>
            } @else {
              @if (selectionMode()) {
                <div class="selection-hint-bar mm-card">
                  <span class="mm-muted">
                    @if (selectedCount() === 0) {
                      Tap records or day headers to select multiple entries
                    } @else {
                      <strong>{{ selectedCount() }}</strong> of {{ store.filteredPeriodTransactions().length }} selected
                    }
                  </span>
                  <button type="button" class="sel-hint-link" (click)="toggleSelectAllVisible()">
                    {{ allVisibleSelected() ? 'Deselect All' : 'Select All (' + store.filteredPeriodTransactions().length + ')' }}
                  </button>
                </div>
              }

              @for (day of groupedDays(); track day.dateKey) {
                <div class="day-group mm-card">
                  <div class="day-header">
                    @if (selectionMode()) {
                      <button
                        type="button"
                        class="day-title-select"
                        (click)="toggleDaySelection(day)"
                        [attr.aria-label]="'Select all records for ' + day.label"
                      >
                        <ion-checkbox
                          class="passive-checkbox"
                          [checked]="isDayFullySelected(day)"
                          [indeterminate]="isDayPartiallySelected(day)"
                        ></ion-checkbox>
                        <span class="day-title">{{ day.label }}</span>
                      </button>
                    } @else {
                      <span class="day-title">{{ day.label }}</span>
                    }
                    <div class="day-header-actions">
                      <span
                        class="day-net"
                        [class.mm-amount-income]="day.netMinor > 0"
                        [class.mm-amount-expense]="day.netMinor < 0"
                      >
                        {{ store.formatMoney(day.netMinor, true) }}
                      </span>
                      @if (!selectionMode()) {
                        <ion-button
                          fill="clear"
                          size="small"
                          color="danger"
                          class="day-clear-btn"
                          (click)="confirmClearDay(day)"
                          aria-label="Clear day records"
                          title="Clear all records for this day"
                        >
                          <ion-icon slot="icon-only" name="trash-outline"></ion-icon>
                        </ion-button>
                      }
                    </div>
                  </div>

                  <div class="day-items">
                    @for (tx of day.items; track tx.id) {
                      <div
                        class="tx-row"
                        [class.selected]="!selectionMode() && selectedTx()?.id === tx.id"
                        [class.multi-selected]="selectionMode() && isRecordSelected(tx.id)"
                        (pointerdown)="onRowPointerDown(tx, $event)"
                        (pointermove)="onRowPointerMove($event)"
                        (pointerup)="onRowPointerEnd()"
                        (pointercancel)="onRowPointerEnd()"
                        (pointerleave)="onRowPointerEnd()"
                        (contextmenu)="onRowContextMenu($event)"
                        (click)="selectOrEdit(tx)"
                      >
                        @if (selectionMode()) {
                          <ion-checkbox
                            class="tx-select-check passive-checkbox"
                            [checked]="isRecordSelected(tx.id)"
                          ></ion-checkbox>
                        }
                        <div class="tx-icon" [style.background]="getTxColor(tx)">
                          <ion-icon [name]="getTxIcon(tx)"></ion-icon>
                        </div>

                        <div class="tx-meta">
                          <div class="tx-title-row">
                            <span class="tx-title">{{ getTxTitle(tx) }}</span>
                            @if (getLinkedSplit(tx); as linkedSplit) {
                              <span class="split-link-chip" [class.settlement]="linkedSplit.isSettlement">
                                <ion-icon name="people-outline"></ion-icon>
                                {{ getSplitChipLabel(linkedSplit) }}
                              </span>
                            }
                            @if ((tx.items?.length ?? 0) > 0) {
                              <span class="items-count-chip">{{ tx.items!.length }} items</span>
                            }
                          </div>
                          <div class="tx-subtitle mm-muted">
                            <span>{{ getAccountName(tx.accountId) }}</span>
                            @if (tx.type === 'transfer' && tx.toAccountId) {
                              <span> → {{ getAccountName(tx.toAccountId) }}</span>
                            }
                            @if (tx.note) {
                              <span> • {{ tx.note }}</span>
                            }
                          </div>
                        </div>

                        <div class="tx-right">
                          <span
                            class="tx-amount"
                            [class.mm-amount-income]="tx.type === 'income'"
                            [class.mm-amount-expense]="tx.type === 'expense'"
                            [class.mm-amount-transfer]="tx.type === 'transfer'"
                          >
                            {{ formatTxAmount(tx) }}
                          </span>
                          <span class="tx-time mm-muted">{{ formatTime(tx.occurredAt) }}</span>
                        </div>

                        @if (!selectionMode()) {
                          <ion-button
                            fill="clear"
                            size="small"
                            class="tx-detail-btn"
                            (pointerdown)="$event.stopPropagation()"
                            (click)="$event.stopPropagation(); openRecordDetails(tx)"
                            aria-label="In-detail breakdown"
                            title="In-detail breakdown (Add / Edit items)"
                          >
                            <ion-icon slot="icon-only" name="list-outline"></ion-icon>
                          </ion-button>
                        }
                      </div>
                    }
                  </div>
                </div>
              }
            }
          </div>

          <!-- Desktop Detail / Inspector Panel -->
          <aside class="inspector-column mm-desktop-only">
            @if (activeSelectedTx(); as tx) {
              <div class="inspector-card mm-card">
                <div class="inspector-header">
                  <div class="tx-icon large" [style.background]="getTxColor(tx)">
                    <ion-icon [name]="getTxIcon(tx)"></ion-icon>
                  </div>
                  <div>
                    <h3>{{ getTxTitle(tx) }}</h3>
                    <span class="mm-muted">{{ tx.type | uppercase }}</span>
                  </div>
                </div>

                <div
                  class="inspector-amount"
                  [class.mm-amount-income]="tx.type === 'income'"
                  [class.mm-amount-expense]="tx.type === 'expense'"
                  [class.mm-amount-transfer]="tx.type === 'transfer'"
                >
                  {{ formatTxAmount(tx) }}
                </div>

                <div class="inspector-rows">
                  <div><span class="mm-muted">Account</span><strong>{{ getAccountName(tx.accountId) }}</strong></div>
                  @if (tx.type === 'transfer' && tx.toAccountId) {
                    <div><span class="mm-muted">To Account</span><strong>{{ getAccountName(tx.toAccountId) }}</strong></div>
                  }
                  <div><span class="mm-muted">Date & Time</span><strong>{{ formatFullDate(tx.occurredAt) }}</strong></div>
                  <div><span class="mm-muted">Notes</span><strong>{{ tx.note || '—' }}</strong></div>
                </div>

                @if (getLinkedSplit(tx); as linkedSplit) {
                  <div class="inspector-split-box">
                    <div class="split-box-head">
                      <span class="split-link-chip" [class.settlement]="linkedSplit.isSettlement">
                        <ion-icon name="people-outline"></ion-icon>
                        {{ getSplitChipLabel(linkedSplit) }}
                      </span>
                      <strong class="mm-num">{{ store.formatMoney(linkedSplit.totalMinor) }}</strong>
                    </div>
                    <div class="split-box-title">{{ linkedSplit.title }}</div>
                    <div class="split-box-actions">
                      <ion-button size="small" fill="outline" (click)="editLinkedSplit(linkedSplit)">
                        Edit Split
                      </ion-button>
                      <ion-button size="small" fill="outline" (click)="openSplitsTab()">
                        Splits Tab
                      </ion-button>
                      <ion-button size="small" fill="clear" color="danger" (click)="confirmDeleteLinkedSplit(linkedSplit, tx)">
                        Remove Split
                      </ion-button>
                    </div>
                  </div>
                }

                <div class="inspector-breakdown">
                  <app-item-breakdown-editor
                    [compact]="true"
                    [items]="tx.items ?? []"
                    [overallAmountMinor]="tx.amountMinor"
                    [autoSyncTotal]="inspectorAutoSync()"
                    (itemsChange)="onInspectorItemsChange(tx, $event)"
                    (autoSyncTotalChange)="inspectorAutoSync.set($event)"
                    (syncTotalRequested)="syncInspectorTotal(tx, $event)"
                  ></app-item-breakdown-editor>
                </div>

                <div class="inspector-actions">
                  <ion-button expand="block" (click)="openEditModal(tx)">
                    <ion-icon slot="start" name="create-outline"></ion-icon>
                    Edit
                  </ion-button>
                  <ion-button expand="block" fill="outline" (click)="duplicateTx(tx)">
                    Duplicate
                  </ion-button>
                  <ion-button expand="block" fill="outline" color="danger" (click)="deleteTx(tx)">
                    <ion-icon slot="start" name="trash-outline"></ion-icon>
                    Delete
                  </ion-button>
                </div>
              </div>
            } @else {
              <div class="inspector-card mm-card empty-inspector">
                <ion-icon name="wallet-outline"></ion-icon>
                <h4>Total Net Worth</h4>
                <div class="net-worth-val">{{ store.formatMoney(store.totalNetWorthMinor()) }}</div>
                <p class="mm-muted">Select any transaction on the left to inspect, edit, duplicate, or delete it.</p>
                <ion-button expand="block" (click)="openNewModal()">
                  <ion-icon slot="start" name="add"></ion-icon>
                  New Transaction (N)
                </ion-button>
              </div>
            }
          </aside>
        </div>
      </div>

      @if (!selectionMode()) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end" class="mm-mobile-only mm-fab">
          <ion-fab-button color="primary" (click)="openNewModal()" aria-label="Add transaction">
            <ion-icon name="add"></ion-icon>
          </ion-fab-button>
        </ion-fab>
      }
    </ion-content>
  `,
  styles: [`
    .records-container {
      max-width: 1180px;
      margin: 0 auto;
      padding: clamp(10px, 2vw, 18px) clamp(10px, 2.2vw, 18px) 92px;
      width: 100%;
      box-sizing: border-box;
      overflow-x: hidden;
    }
    .search-wrap {
      margin-bottom: 10px;
    }
    .filter-bar {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 145px), 1fr));
      gap: 10px;
      padding: 12px;
      margin-bottom: 12px;
      align-items: end;
    }
    .records-split {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 16px;
      align-items: start;
      width: 100%;
    }
    @media (min-width: 992px) {
      .records-split {
        grid-template-columns: minmax(0, 1.65fr) minmax(290px, 1fr);
      }
    }
    .ledger-column {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
      width: 100%;
    }
    .selection-toolbar {
      background: var(--mm-surface) !important;
      --background: var(--mm-surface);
      --color: var(--mm-text);
      --border-color: var(--mm-border);
      border-bottom: 2px solid var(--ion-color-primary);
    }
    .sel-bar-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      min-height: 44px;
    }
    .sel-bar-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .sel-close-pill {
      width: 36px;
      height: 36px;
      border-radius: 11px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .sel-count-copy {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .sel-count-num {
      font-size: calc(15px * var(--mm-font-scale, 1));
      font-weight: 800;
      letter-spacing: -0.015em;
      color: var(--mm-text);
      line-height: 1.2;
    }
    .sel-count-net {
      font-size: calc(11.5px * var(--mm-font-scale, 1));
      font-weight: 700;
      color: var(--mm-text-muted);
      line-height: 1.2;
    }
    .sel-bar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .sel-all-pill,
    .sel-delete-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 36px;
      padding: 0 12px;
      border-radius: 11px;
      font-size: calc(12.5px * var(--mm-font-scale, 1));
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }
    .sel-all-pill {
      border: 1.5px solid color-mix(in srgb, var(--mm-accent-readable) 40%, var(--mm-border));
      background: color-mix(in srgb, var(--mm-accent-readable) 12%, var(--mm-surface));
      color: var(--mm-accent-readable);
    }
    .sel-delete-pill {
      border: 1px solid var(--mm-expense);
      background: var(--mm-expense);
      color: #ffffff;
    }
    .sel-delete-pill:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .selection-hint-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      font-size: calc(12px * var(--mm-font-scale, 1));
      background: color-mix(in srgb, var(--ion-color-primary) 7%, var(--mm-surface));
      border: 1px solid color-mix(in srgb, var(--ion-color-primary) 24%, var(--mm-border));
    }
    .sel-hint-link {
      border: none;
      background: transparent;
      color: var(--mm-accent-readable);
      font-size: calc(12px * var(--mm-font-scale, 1));
      font-weight: 700;
      cursor: pointer;
      padding: 2px 4px;
    }
    .day-title-select {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 0;
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
      text-align: left;
    }
    .passive-checkbox {
      pointer-events: none;
      --size: 18px;
      flex-shrink: 0;
    }
    .day-group {
      overflow: hidden;
      animation: mmCardRise 0.25s var(--mm-ease) both;
    }
    .day-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 14px;
      background: var(--mm-surface-elevated);
      border-bottom: 1px solid var(--mm-border);
      font-size: 12.5px;
      font-weight: 800;
      letter-spacing: 0.01em;
    }
    .day-header-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .day-clear-btn {
      margin: 0;
      width: 26px;
      height: 26px;
      min-width: 26px;
      min-height: 26px;
      --padding-start: 0;
      --padding-end: 0;
      font-size: 15px;
    }
    .day-items {
      display: flex;
      flex-direction: column;
    }
    .tx-row {
      display: flex;
      align-items: center;
      gap: clamp(9px, 2vw, 12px);
      padding: 11px clamp(10px, 2.5vw, 14px);
      border-bottom: 1px solid var(--mm-border);
      border-left: 3px solid transparent;
      cursor: pointer;
      user-select: none;
      -webkit-user-select: none;
      -webkit-touch-callout: none;
      transition: background 0.14s var(--mm-ease), border-color 0.14s var(--mm-ease), transform 0.12s var(--mm-ease);
    }
    .tx-row:last-child {
      border-bottom: none;
    }
    .tx-row:hover {
      background: color-mix(in srgb, var(--ion-color-primary) 6%, transparent);
    }
    .tx-row.selected,
    .tx-row.multi-selected {
      background: color-mix(in srgb, var(--ion-color-primary) 10%, transparent);
      border-left-color: var(--ion-color-primary);
    }
    .tx-select-check {
      margin-right: 2px;
    }
    .tx-row:active {
      transform: scale(0.995);
    }
    .tx-icon {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      flex-shrink: 0;
      box-shadow: 0 3px 8px rgba(0, 0, 0, 0.12);
    }
    .tx-icon.large {
      width: 46px;
      height: 46px;
      border-radius: 14px;
      font-size: 22px;
    }
    .tx-meta {
      flex: 1;
      min-width: 0;
    }
    .tx-title-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .tx-title {
      font-size: calc(14.5px * var(--mm-font-scale, 1));
      font-weight: 700;
      letter-spacing: -0.012em;
      line-height: 1.3;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .items-count-chip {
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 13%, transparent);
      color: var(--mm-accent-readable);
      flex-shrink: 0;
    }
    .split-link-chip {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 999px;
      background: color-mix(in srgb, #7c3aed 14%, transparent);
      color: color-mix(in srgb, #7c3aed 88%, var(--mm-text));
      border: 1px solid color-mix(in srgb, #7c3aed 26%, transparent);
      max-width: 140px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .split-link-chip.settlement {
      background: color-mix(in srgb, var(--mm-income) 13%, transparent);
      color: var(--mm-income);
      border-color: color-mix(in srgb, var(--mm-income) 28%, transparent);
    }
    .split-link-chip ion-icon {
      font-size: 11px;
      flex-shrink: 0;
    }
    .split-filter-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 9px 12px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .split-filter-pill.active {
      background: color-mix(in srgb, #7c3aed 15%, var(--mm-surface));
      border-color: color-mix(in srgb, #7c3aed 48%, var(--mm-border));
      color: var(--mm-accent-readable);
    }
    .split-active-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 12px;
      margin-bottom: 10px;
      font-size: 12.5px;
    }
    .split-active-actions {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .inspector-split-box {
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .split-box-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .split-box-title {
      font-size: 13px;
      font-weight: 700;
    }
    .split-box-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .tx-detail-btn {
      margin: 0 -4px 0 0;
      width: 30px;
      height: 30px;
      min-width: 30px;
      min-height: 30px;
      --padding-start: 0;
      --padding-end: 0;
      font-size: 17px;
      flex-shrink: 0;
      color: var(--mm-text-muted);
    }
    .tx-subtitle {
      font-size: calc(12.5px * var(--mm-font-scale, 1));
      line-height: 1.35;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tx-right {
      text-align: right;
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex-shrink: 0;
    }
    .tx-amount {
      font-size: calc(15px * var(--mm-font-scale, 1));
      font-weight: 800;
      letter-spacing: -0.02em;
      font-variant-numeric: tabular-nums lining-nums;
    }
    .tx-time {
      font-size: calc(11px * var(--mm-font-scale, 1));
    }
    .empty-state {
      padding: 28px 16px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      min-width: 0;
      width: 100%;
      animation: mmCardRise 0.25s var(--mm-ease) both;
    }
    .empty-badge {
      width: 64px;
      height: 64px;
      border-radius: 20px;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      color: var(--mm-accent-readable);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 30px;
      margin-bottom: 4px;
    }
    .quick-actions-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      width: 100%;
      margin-top: 6px;
    }
    .quick-actions-row ion-button {
      margin: 0;
      font-size: 12px;
      --padding-start: 12px;
      --padding-end: 12px;
    }
    .inspector-card {
      padding: 18px;
      position: sticky;
      top: 12px;
    }
    .inspector-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 14px;
    }
    .inspector-header h3 {
      margin: 0;
      font-size: 18px;
    }
    .inspector-amount {
      font-size: 28px;
      font-weight: 800;
      margin-bottom: 16px;
    }
    .inspector-rows {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-bottom: 14px;
      font-size: 14px;
    }
    .inspector-breakdown {
      margin-bottom: 14px;
    }
    .inspector-rows > div {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 1px solid var(--mm-border);
      padding-bottom: 6px;
    }
    .inspector-actions {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .empty-inspector {
      text-align: center;
    }
    .empty-inspector ion-icon {
      font-size: 40px;
      color: var(--mm-accent-readable);
    }
    .net-worth-val {
      font-size: 26px;
      font-weight: 800;
      margin: 6px 0 8px;
    }
    .mm-fab {
      z-index: 100;
      margin-bottom: 8px;
      margin-right: 4px;
    }
    .pending-card {
      overflow: hidden;
      min-width: 0;
      width: 100%;
      border-color: color-mix(in srgb, var(--ion-color-primary) 45%, var(--mm-border));
    }
    .pending-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: nowrap;
      gap: 8px;
      padding: 10px 12px;
      background: color-mix(in srgb, var(--ion-color-primary) 10%, var(--mm-surface));
      border-bottom: 1px solid var(--mm-border);
    }
    .pending-header > div {
      flex: 1 1 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 13px;
    }
    .pending-header strong,
    .pending-header span {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .pending-header ion-button {
      flex-shrink: 0;
      margin: 0;
      --padding-start: 10px;
      --padding-end: 10px;
      font-size: 12px;
    }
    .pending-header span {
      font-size: 11px;
    }
    .pending-list {
      display: flex;
      flex-direction: column;
    }
    .pending-row {
      display: flex;
      align-items: center;
      flex-wrap: nowrap;
      gap: 8px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--mm-border);
      min-width: 0;
    }
    .pending-row .tx-icon {
      width: 32px;
      height: 32px;
      font-size: 16px;
    }
    .pending-row .tx-meta {
      flex: 1 1 0;
      min-width: 0;
    }
    .pending-row .tx-amount {
      font-size: 13px;
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .pending-row:last-child {
      border-bottom: none;
    }
    .source-tag {
      font-size: 10px;
      text-transform: uppercase;
      color: var(--mm-accent-readable);
      font-weight: 700;
    }
    .pending-btns {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
      width: auto;
    }
    .pending-btns ion-button {
      margin: 0;
      --padding-start: 0;
      --padding-end: 0;
      --padding-top: 0;
      --padding-bottom: 0;
      --border-radius: 8px;
      width: 28px;
      height: 28px;
      min-width: 28px;
      min-height: 28px;
      font-size: 14px;
    }
    @media (min-width: 600px) {
      .pending-row {
        gap: 10px;
      }
      .pending-row .tx-icon {
        width: 38px;
        height: 38px;
        font-size: 18px;
      }
      .pending-row .tx-amount {
        font-size: 15px;
      }
      .pending-btns {
        gap: 6px;
      }
      .pending-btns ion-button {
        width: 32px;
        height: 32px;
        min-width: 32px;
        min-height: 32px;
        font-size: 16px;
      }
    }
  `]
})
export class RecordsPage {
  private readonly modalCtrl = inject(ModalController);
  private readonly alertCtrl = inject(AlertController);
  private readonly toastCtrl = inject(ToastController);
  private readonly router = inject(Router);
  private readonly backNav = inject(BackNavigationService);
  readonly store = inject(FinanceStore);

  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressResetTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressTriggered = false;
  private pressStartX = 0;
  private pressStartY = 0;

  constructor() {
    const unregisterBack = this.backNav.registerHandler(100, () => {
      if (!this.backNav.isRouteActive('/tabs/records')) return false;
      if (this.selectionMode()) {
        this.exitSelectionMode();
        return true;
      }
      if (this.showSearch()) {
        this.toggleSearch();
        return true;
      }
      if (this.showFilters()) {
        this.showFilters.set(false);
        return true;
      }
      if (this.selectedTx()) {
        this.selectedTx.set(null);
        return true;
      }
      return false;
    });

    inject(DestroyRef).onDestroy(() => {
      this.clearLongPressTimer();
      this.clearLongPressResetTimer();
      unregisterBack();
    });
  }

  ionViewWillLeave(): void {
    if (this.selectionMode()) {
      this.exitSelectionMode();
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (!this.selectionMode()) return;
    if (typeof document !== 'undefined' && document.querySelector('ion-modal, ion-alert, ion-action-sheet, ion-popover')) {
      return;
    }
    this.exitSelectionMode();
  }

  readonly showSearch = signal(false);
  readonly showFilters = signal(false);
  readonly selectionMode = signal(false);
  readonly selectedIds = signal<Set<string>>(new Set());
  readonly selectedTx = signal<Transaction | null>(null);
  readonly inspectorAutoSync = signal(false);
  readonly selectedTransactions = computed(() => {
    const ids = this.selectedIds();
    if (ids.size === 0) return [];
    return this.store.filteredPeriodTransactions().filter((t) => ids.has(t.id));
  });
  readonly selectedCount = computed(() => this.selectedTransactions().length);
  readonly selectedNetMinor = computed(() => {
    let net = 0;
    for (const tx of this.selectedTransactions()) {
      if (tx.type === 'income') net += tx.amountMinor;
      else if (tx.type === 'expense') net -= tx.amountMinor;
    }
    return net;
  });
  readonly allVisibleSelected = computed(() => {
    const visible = this.store.filteredPeriodTransactions();
    if (visible.length === 0) return false;
    const ids = this.selectedIds();
    return visible.every((t) => ids.has(t.id));
  });
  readonly activeSelectedTx = computed(() => {
    const sel = this.selectedTx();
    if (!sel) return null;
    return this.store.activeTransactions().find((t) => t.id === sel.id) ?? null;
  });

  readonly groupedDays = computed<DayGroup[]>(() => {
    const groups = new Map<string, DayGroup>();
    for (const tx of this.store.filteredPeriodTransactions()) {
      const d = new Date(tx.occurredAt);
      const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      let group = groups.get(dateKey);
      if (!group) {
        group = {
          dateKey,
          label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
          netMinor: 0,
          items: []
        };
        groups.set(dateKey, group);
      }
      group.items.push(tx);
      if (tx.type === 'income') group.netMinor += tx.amountMinor;
      else if (tx.type === 'expense') group.netMinor -= tx.amountMinor;
    }
    return Array.from(groups.values());
  });

  toggleSearch(): void {
    this.showSearch.update((v) => !v);
    if (!this.showSearch()) {
      this.store.searchQuery.set('');
    }
  }

  setFilterType(value: string): void {
    if (value === 'income' || value === 'expense' || value === 'transfer') {
      this.store.filterType.set(value as TransactionType);
    } else {
      this.store.filterType.set(null);
    }
  }

  getAccountName(id: string): string {
    return this.store.activeAccounts().find((a) => a.id === id)?.name ?? 'Account';
  }

  getLinkedSplit(tx: Transaction): SplitExpense | null {
    return this.store.getLinkedSplitExpense(tx.id);
  }

  getSplitChipLabel(exp: SplitExpense): string {
    return this.store.getSplitBadgeLabel(exp);
  }

  async openSplitsTab(): Promise<void> {
    await this.router.navigateByUrl('/tabs/splits');
  }

  async editLinkedSplit(exp: SplitExpense): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: SplitExpenseModalComponent,
      componentProps: { existing: exp }
    });
    await modal.present();
  }

  async confirmDeleteLinkedSplit(exp: SplitExpense, tx: Transaction): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Remove Splitwise Entry?',
      message: `Remove "${exp.title}" (${this.store.formatMoney(exp.totalMinor)}) from Splitwise?`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Remove Split Only',
          handler: () => {
            void this.store.deleteSplitExpense(exp.id, { alsoDeleteLinkedTransaction: false });
          }
        },
        {
          text: 'Remove Both',
          role: 'destructive',
          handler: () => {
            void this.store.deleteSplitExpense(exp.id, { alsoDeleteLinkedTransaction: true }).then(() => {
              if (this.selectedTx()?.id === tx.id) {
                this.selectedTx.set(null);
              }
            });
          }
        }
      ]
    });
    await alert.present();
  }

  getTxTitle(tx: Transaction): string {
    if (tx.type === 'transfer') return 'Transfer';
    return this.store.activeCategories().find((c) => c.id === tx.categoryId)?.name ?? 'Uncategorized';
  }

  getTxIcon(tx: Transaction): string {
    if (tx.type === 'transfer') return 'swap-horizontal-outline';
    return this.store.activeCategories().find((c) => c.id === tx.categoryId)?.icon ?? 'pricetag-outline';
  }

  getTxColor(tx: Transaction): string {
    if (tx.type === 'transfer') return '#1976d2';
    return this.store.activeCategories().find((c) => c.id === tx.categoryId)?.color ?? '#607d8b';
  }

  formatTxAmount(tx: Transaction): string {
    if (tx.type === 'income') return `+${this.store.formatMoney(tx.amountMinor)}`;
    if (tx.type === 'expense') return `-${this.store.formatMoney(tx.amountMinor)}`;
    return this.store.formatMoney(tx.amountMinor);
  }

  formatTime(iso: string): string {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  formatFullDate(iso: string): string {
    return new Date(iso).toLocaleString();
  }

  enterSelectionMode(initialIds?: string[]): void {
    if (this.store.filteredPeriodTransactions().length === 0) return;
    this.selectedIds.set(new Set(initialIds ?? []));
    this.selectionMode.set(true);
  }

  exitSelectionMode(): void {
    this.clearLongPressTimer();
    this.clearLongPressResetTimer();
    this.longPressTriggered = false;
    this.selectionMode.set(false);
    this.selectedIds.set(new Set());
  }

  onRowPointerDown(tx: Transaction, event: PointerEvent): void {
    if (this.selectionMode()) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.clearLongPressTimer();
    this.clearLongPressResetTimer();
    this.longPressTriggered = false;
    this.pressStartX = event.clientX;
    this.pressStartY = event.clientY;
    this.longPressTimer = setTimeout(() => {
      this.longPressTimer = null;
      this.longPressTriggered = true;
      this.enterSelectionMode([tx.id]);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(20);
      }
    }, 450);
  }

  onRowPointerMove(event: PointerEvent): void {
    if (!this.longPressTimer) return;
    const dx = event.clientX - this.pressStartX;
    const dy = event.clientY - this.pressStartY;
    if (Math.hypot(dx, dy) > 10) {
      this.clearLongPressTimer();
    }
  }

  onRowPointerEnd(): void {
    this.clearLongPressTimer();
    if (this.longPressTriggered) {
      this.clearLongPressResetTimer();
      this.longPressResetTimer = setTimeout(() => {
        this.longPressResetTimer = null;
        this.longPressTriggered = false;
      }, 80);
    }
  }

  onRowContextMenu(event: Event): void {
    event.preventDefault();
  }

  private clearLongPressTimer(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private clearLongPressResetTimer(): void {
    if (this.longPressResetTimer !== null) {
      clearTimeout(this.longPressResetTimer);
      this.longPressResetTimer = null;
    }
  }

  isRecordSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }

  toggleRecordSelection(id: string): void {
    this.selectedIds.update((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  isDayFullySelected(day: DayGroup): boolean {
    if (day.items.length === 0) return false;
    const ids = this.selectedIds();
    return day.items.every((tx) => ids.has(tx.id));
  }

  isDayPartiallySelected(day: DayGroup): boolean {
    const ids = this.selectedIds();
    let count = 0;
    for (const tx of day.items) {
      if (ids.has(tx.id)) count += 1;
    }
    return count > 0 && count < day.items.length;
  }

  toggleDaySelection(day: DayGroup): void {
    const selectAllInDay = !this.isDayFullySelected(day);
    this.selectedIds.update((prev) => {
      const next = new Set(prev);
      for (const tx of day.items) {
        if (selectAllInDay) next.add(tx.id);
        else next.delete(tx.id);
      }
      return next;
    });
  }

  toggleSelectAllVisible(): void {
    const visible = this.store.filteredPeriodTransactions();
    if (visible.length === 0) return;
    if (this.allVisibleSelected()) {
      this.selectedIds.set(new Set());
      return;
    }
    this.selectedIds.set(new Set(visible.map((t) => t.id)));
  }

  selectOrEdit(tx: Transaction): void {
    if (this.longPressTriggered) {
      this.longPressTriggered = false;
      this.clearLongPressResetTimer();
      return;
    }
    if (this.selectionMode()) {
      this.toggleRecordSelection(tx.id);
      return;
    }
    if (typeof window !== 'undefined' && window.innerWidth >= 992) {
      this.setInspectorSelection(tx);
      return;
    }
    void this.openEditModal(tx);
  }

  private setInspectorSelection(tx: Transaction): void {
    this.selectedTx.set(tx);
    this.inspectorAutoSync.set(shouldAutoSyncLineItems(tx.amountMinor, tx.items));
  }

  async openRecurringModal(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: RecurringModalComponent
    });
    await modal.present();
  }

  getDraftIcon(draft: CapturedDraft): string {
    return this.store.activeCategories().find((c) => c.id === draft.categoryId)?.icon ?? 'pricetag-outline';
  }

  getDraftColor(draft: CapturedDraft): string {
    return this.store.activeCategories().find((c) => c.id === draft.categoryId)?.color ?? '#1b6b46';
  }

  async editDraft(draft: CapturedDraft): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: TransactionModalComponent,
      componentProps: { presetDraft: draft }
    });
    await modal.present();
    const { role } = await modal.onWillDismiss();
    if (role === 'saved') {
      await this.store.dismissDraft(draft.id);
    }
  }

  async openNewModal(presetType?: TransactionType): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: TransactionModalComponent,
      componentProps: presetType ? { presetType } : undefined
    });
    await modal.present();
  }

  async openEditModal(tx: Transaction): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: TransactionModalComponent,
      componentProps: { existing: tx }
    });
    await modal.present();
    const { data, role } = await modal.onWillDismiss<Transaction>();
    if (role === 'saved' && data) {
      this.setInspectorSelection(data);
    }
  }

  async duplicateTx(tx: Transaction): Promise<void> {
    const copiedItems = (tx.items ?? []).map((item) => ({ ...item, id: createUuid() }));
    const created = await this.store.saveTransaction({
      type: tx.type,
      amountMinor: tx.amountMinor,
      accountId: tx.accountId,
      toAccountId: tx.toAccountId,
      categoryId: tx.categoryId,
      note: tx.note,
      occurredAt: new Date().toISOString(),
      items: copiedItems
    });
    this.setInspectorSelection(created);
  }

  async openRecordDetails(tx: Transaction): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: RecordDetailModalComponent,
      componentProps: { transactionId: tx.id }
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<{ transaction?: Transaction }>();
    if (role === 'edit' && data?.transaction) {
      await this.openEditModal(data.transaction);
    }
  }

  async onInspectorItemsChange(tx: Transaction, nextItems: TransactionLineItem[]): Promise<void> {
    const itemsSum = computeLineItemsTotalMinor(nextItems);
    const nextAmountMinor =
      this.inspectorAutoSync() && nextItems.length > 0 && itemsSum > 0 ? itemsSum : tx.amountMinor;

    const updated = await this.store.saveTransaction({
      id: tx.id,
      type: tx.type,
      amountMinor: nextAmountMinor,
      accountId: tx.accountId,
      toAccountId: tx.toAccountId,
      categoryId: tx.categoryId,
      note: tx.note,
      occurredAt: tx.occurredAt,
      items: nextItems
    });
    this.selectedTx.set(updated);
  }

  async syncInspectorTotal(tx: Transaction, totalMinor: number): Promise<void> {
    if (totalMinor <= 0) return;
    const updated = await this.store.saveTransaction({
      id: tx.id,
      type: tx.type,
      amountMinor: totalMinor,
      accountId: tx.accountId,
      toAccountId: tx.toAccountId,
      categoryId: tx.categoryId,
      note: tx.note,
      occurredAt: tx.occurredAt,
      items: tx.items ?? []
    });
    this.selectedTx.set(updated);
  }

  async deleteTx(tx: Transaction): Promise<void> {
    await this.store.deleteTransaction(tx.id);
    if (this.selectedTx()?.id === tx.id) {
      this.selectedTx.set(null);
    }
  }

  async confirmClearPeriod(): Promise<void> {
    await this.presentClearDialog(
      this.store.periodTransactions(),
      `${this.store.periodGranularity()} clear`,
      this.store.periodLabel(),
      'Clear All'
    );
  }

  async confirmClearDay(day: DayGroup): Promise<void> {
    await this.presentClearDialog(day.items, 'Day Clear', day.label, 'Clear Day');
  }

  async confirmDeleteSelected(): Promise<void> {
    const selected = this.selectedTransactions();
    if (selected.length === 0) return;
    const label = `${selected.length} selected record${selected.length === 1 ? '' : 's'}`;
    await this.presentClearDialog(
      selected,
      'Bulk Delete',
      label,
      'Delete Selected',
      `Delete ${label}?`
    );
  }

  private async presentClearDialog(
    txs: readonly Transaction[],
    scopeTag: string,
    scopeLabel: string,
    confirmLabel: string,
    customTitle?: string
  ): Promise<void> {
    if (txs.length === 0) return;

    let expenseMinor = 0;
    let incomeMinor = 0;
    for (const tx of txs) {
      if (tx.type === 'expense') expenseMinor += tx.amountMinor;
      else if (tx.type === 'income') incomeMinor += tx.amountMinor;
    }

    const modal = await this.modalCtrl.create({
      component: ClearConfirmDialogComponent,
      cssClass: 'fynvo-confirm-modal',
      componentProps: {
        title: customTitle ?? `Clear ${scopeLabel}?`,
        scopeTag,
        scopeLabel,
        count: txs.length,
        expenseFormatted: expenseMinor > 0 ? this.store.formatMoney(expenseMinor) : '',
        incomeFormatted: incomeMinor > 0 ? this.store.formatMoney(incomeMinor) : '',
        confirmLabel
      }
    });

    await modal.present();
    const { role } = await modal.onDidDismiss();
    if (role === 'confirm') {
      await this.executeClear(txs.map((t) => t.id), scopeLabel, scopeTag === 'Bulk Delete');
    }
  }

  private async executeClear(ids: string[], scopeLabel: string, fromBulkDelete = false): Promise<void> {
    const idSet = new Set(ids);
    const removed = await this.store.deleteTransactions(ids);
    if (this.selectedTx() && idSet.has(this.selectedTx()!.id)) {
      this.selectedTx.set(null);
    }
    if (fromBulkDelete || this.selectionMode()) {
      this.exitSelectionMode();
    }
    if (removed > 0) {
      const toast = await this.toastCtrl.create({
        message: fromBulkDelete
          ? `Deleted ${removed} selected record${removed === 1 ? '' : 's'}.`
          : `Cleared ${removed} record${removed === 1 ? '' : 's'} from ${scopeLabel}.`,
        duration: 2400,
        position: 'bottom'
      });
      await toast.present();
    }
  }
}
