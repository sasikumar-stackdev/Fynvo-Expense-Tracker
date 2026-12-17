import { CommonModule } from '@angular/common';
import { Component, computed, HostListener, inject, Input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  AlertController,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToolbar,
  ModalController,
  ToastController
} from '@ionic/angular/standalone';
import {
  CapturedDraft,
  computeLineItemsTotalMinor,
  evaluateCalculatorExpression,
  matchMerchantRule,
  minorToMajor,
  parseMajorToMinor,
  shouldAutoSyncLineItems,
  Transaction,
  TransactionLineItem,
  TransactionType
} from '@fynvo/shared';
import { FinanceStore } from '../../core/finance.store';
import { ItemBreakdownEditorComponent } from '../../shared/item-breakdown-editor.component';
import { SplitExpenseModalComponent } from '../splits/split-expense-modal.component';

@Component({
  selector: 'app-transaction-modal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSegment,
    IonSegmentButton,
    ItemBreakdownEditorComponent
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button (click)="cancel()">
            <ion-icon slot="start" name="close"></ion-icon>
            Cancel
          </ion-button>
        </ion-buttons>
        <ion-title>{{ existing ? 'Edit Record' : 'New Record' }}</ion-title>
        <ion-buttons slot="end">
          @if (existing) {
            <ion-button color="danger" (click)="deleteExisting()" aria-label="Delete record">
              <ion-icon slot="icon-only" name="trash-outline"></ion-icon>
            </ion-button>
          }
          <ion-button strong="true" (click)="save()" [disabled]="!canSave()">
            <ion-icon slot="start" name="checkmark"></ion-icon>
            Save
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <div class="tx-modal-shell">
        <ion-segment [value]="txType()" (ionChange)="onTypeChange($event.detail.value)">
          <ion-segment-button value="income">INCOME</ion-segment-button>
          <ion-segment-button value="expense">EXPENSE</ion-segment-button>
          <ion-segment-button value="transfer">TRANSFER</ion-segment-button>
        </ion-segment>

        <!-- Account & Category Pickers -->
        <div class="selectors-grid">
          <div class="picker-block">
            <label>{{ txType() === 'transfer' ? 'From Account' : 'Account' }}</label>
            <select [ngModel]="accountId()" (ngModelChange)="accountId.set($event)" class="mm-select">
              @for (acc of store.activeAccounts(); track acc.id) {
                <option [value]="acc.id">{{ acc.name }}</option>
              }
            </select>
          </div>

          @if (txType() === 'transfer') {
            <div class="picker-block">
              <label>To Account</label>
              <select [ngModel]="toAccountId()" (ngModelChange)="toAccountId.set($event)" class="mm-select">
                @for (acc of store.activeAccounts(); track acc.id) {
                  <option [value]="acc.id" [disabled]="acc.id === accountId()">{{ acc.name }}</option>
                }
              </select>
            </div>
          } @else {
            <div class="picker-block">
              <label>Category</label>
              <div class="selected-cat-pill" (click)="showCategoryGrid.set(!showCategoryGrid())">
                @if (selectedCategory(); as cat) {
                  <span class="cat-dot" [style.background]="cat.color">
                    <ion-icon [name]="cat.icon"></ion-icon>
                  </span>
                  <span>{{ cat.name }}</span>
                } @else {
                  <span>Select Category</span>
                }
                <ion-icon [name]="showCategoryGrid() ? 'chevron-down-outline' : 'chevron-forward'" class="chevron"></ion-icon>
              </div>
            </div>
          }
        </div>

        @if (txType() !== 'transfer' && showCategoryGrid()) {
          <div class="category-grid mm-card">
            @for (cat of availableCategories(); track cat.id) {
              <button
                type="button"
                class="cat-tile"
                [class.selected]="categoryId() === cat.id"
                (click)="pickCategory(cat.id)"
              >
                <span class="cat-tile-icon" [style.background]="cat.color">
                  <ion-icon [name]="cat.icon"></ion-icon>
                </span>
                <span class="cat-tile-name">{{ cat.name }}</span>
              </button>
            }
          </div>
        }

        <!-- Note & Date -->
        <div class="meta-row">
          <input
            type="text"
            class="mm-input note-input"
            placeholder="Add notes (e.g. Lunch, Cab, Groceries)..."
            [ngModel]="note()"
            (ngModelChange)="note.set($event)"
          />
          <input
            type="datetime-local"
            class="mm-input date-input"
            [ngModel]="occurredAtLocal()"
            (ngModelChange)="occurredAtLocal.set($event)"
          />
        </div>

        <!-- Optional In-Detail Itemized Breakdown -->
        <div class="details-toggle-bar">
          <button type="button" class="details-toggle-btn" (click)="toggleItemsEditor()">
            <ion-icon name="list-outline"></ion-icon>
            <span>{{ items().length > 0 ? 'Itemized Details (' + items().length + ')' : 'Add Itemized Details' }}</span>
            @if (items().length > 0) {
              <span class="details-sum-chip mm-num">{{ store.formatMoney(itemsTotalMinor()) }}</span>
            }
            <ion-icon [name]="showItemsEditor() ? 'chevron-down-outline' : 'chevron-forward'" class="chevron"></ion-icon>
          </button>
        </div>

        @if (showItemsEditor()) {
          <app-item-breakdown-editor
            [compact]="true"
            [items]="items()"
            [overallAmountMinor]="evaluatedMinor()"
            [autoSyncTotal]="autoSyncItemsTotal()"
            (itemsChange)="onItemsChange($event)"
            (autoSyncTotalChange)="autoSyncItemsTotal.set($event)"
            (syncTotalRequested)="applyItemsTotal($event)"
          ></app-item-breakdown-editor>
        }

        @if (linkedSplit(); as split) {
          <div class="linked-split-card mm-card">
            <div class="linked-split-top">
              <div class="linked-split-title">
                <ion-icon name="people-outline"></ion-icon>
                <span>{{ store.getSplitBadgeLabel(split) }}</span>
              </div>
              <strong class="mm-num">{{ store.formatMoney(split.totalMinor) }}</strong>
            </div>
            <div class="linked-split-sub mm-muted">
              {{ split.title }} • Tracked in Splitwise
            </div>
            <div class="linked-split-actions">
              @if (!split.isSettlement) {
                <ion-button size="small" fill="outline" (click)="editLinkedSplit()">
                  Edit Split
                </ion-button>
              }
              <ion-button size="small" fill="outline" (click)="goToSplits()">
                View Splits
              </ion-button>
              <ion-button size="small" fill="clear" color="danger" (click)="removeLinkedSplit()">
                Remove Split
              </ion-button>
            </div>
          </div>
        } @else if (txType() === 'expense' && evaluatedMinor() > 0) {
          <ion-button size="small" fill="outline" expand="block" (click)="openSplitWithFriends()">
            <ion-icon slot="start" name="people-outline"></ion-icon>
            Split with Friends ({{ store.formatMoney(evaluatedMinor()) }})
          </ion-button>
        }

        <!-- Calculator Display -->
        <div class="calc-display mm-card">
          <div class="calc-expr mm-muted">{{ expression() || '0' }}</div>
          <div
            class="calc-result"
            [class.mm-amount-income]="txType() === 'income'"
            [class.mm-amount-expense]="txType() === 'expense'"
            [class.mm-amount-transfer]="txType() === 'transfer'"
          >
            {{ store.formatMoney(evaluatedMinor()) }}
          </div>
        </div>

        <!-- Built-in Calculator Keypad -->
        <div class="calc-keypad">
          <button type="button" class="calc-btn op" (click)="appendOp('+')">+</button>
          <button type="button" class="calc-btn" (click)="appendChar('7')">7</button>
          <button type="button" class="calc-btn" (click)="appendChar('8')">8</button>
          <button type="button" class="calc-btn" (click)="appendChar('9')">9</button>

          <button type="button" class="calc-btn op" (click)="appendOp('-')">-</button>
          <button type="button" class="calc-btn" (click)="appendChar('4')">4</button>
          <button type="button" class="calc-btn" (click)="appendChar('5')">5</button>
          <button type="button" class="calc-btn" (click)="appendChar('6')">6</button>

          <button type="button" class="calc-btn op" (click)="appendOp('×')">×</button>
          <button type="button" class="calc-btn" (click)="appendChar('1')">1</button>
          <button type="button" class="calc-btn" (click)="appendChar('2')">2</button>
          <button type="button" class="calc-btn" (click)="appendChar('3')">3</button>

          <button type="button" class="calc-btn op" (click)="appendOp('÷')">÷</button>
          <button type="button" class="calc-btn" (click)="appendChar('0')">0</button>
          <button type="button" class="calc-btn" (click)="appendChar('.')">.</button>
          <button type="button" class="calc-btn op" (click)="backspace()">
            <ion-icon name="backspace-outline"></ion-icon>
          </button>

          <button type="button" class="calc-btn clear" (click)="clearExpr()">C</button>
          <button type="button" class="calc-btn equals" (click)="evaluateNow()">=</button>
          <button type="button" class="calc-btn save-btn" [disabled]="!canSave()" (click)="save()">
            {{ existing ? 'Update' : 'Save Record' }}
          </button>
        </div>
      </div>
    </ion-content>
  `,
  styles: [`
    .tx-modal-shell {
      max-width: 560px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .selectors-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .picker-block {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .picker-block label {
      font-size: 12px;
      font-weight: 600;
      color: var(--mm-text-muted);
    }
    .mm-select, .mm-input {
      width: 100%;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text);
      font-size: 14px;
    }
    .selected-cat-pill {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 10px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text);
      cursor: pointer;
      min-height: 41px;
    }
    .selected-cat-pill .chevron {
      margin-left: auto;
      color: var(--mm-text-muted);
    }
    .cat-dot {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      color: #fff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      flex-shrink: 0;
    }
    .category-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
      gap: 8px;
      padding: 8px;
      min-height: 166px;
      max-height: 166px;
      align-content: start;
      flex-shrink: 0;
      overflow-y: auto;
      animation: mmPopIn 0.18s var(--mm-ease) both;
    }
    .cat-tile {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      padding: 6px 4px;
      height: 70px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--mm-text);
      cursor: pointer;
    }
    .cat-tile.selected {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
    }
    .cat-tile-icon {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
    }
    .cat-tile-name {
      font-size: 11px;
      text-align: center;
      line-height: 1.2;
      word-break: break-word;
    }
    .meta-row {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 8px;
    }
    @media (max-width: 520px) {
      .meta-row {
        grid-template-columns: 1fr;
      }
    }
    .calc-display {
      padding: 12px 16px;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      background: var(--mm-surface-elevated);
    }
    .calc-expr {
      font-size: 15px;
      font-family: var(--mm-font-mono);
      overflow-x: auto;
    }
    .calc-result {
      font-size: 28px;
      font-weight: 800;
      font-family: var(--mm-font-mono);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .calc-keypad {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
    }
    .calc-btn {
      height: 46px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text);
      font-size: 18px;
      font-weight: 700;
      font-family: var(--mm-font-mono);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: transform 0.1s var(--mm-ease), background-color 0.14s var(--mm-ease), border-color 0.14s var(--mm-ease);
    }
    .calc-btn:hover {
      border-color: color-mix(in srgb, var(--ion-color-primary) 45%, var(--mm-border));
    }
    .calc-btn:active {
      transform: scale(0.94);
    }
    .calc-btn.op {
      background: var(--mm-surface-elevated);
      color: var(--mm-accent-readable);
    }
    .calc-btn.clear {
      color: var(--mm-expense);
    }
    .calc-btn.equals {
      background: color-mix(in srgb, var(--ion-color-primary) 16%, var(--mm-surface));
      color: var(--mm-accent-readable);
    }
    .calc-btn.save-btn {
      grid-column: span 2;
      background: var(--ion-color-primary);
      color: #ffffff;
      border-color: var(--ion-color-primary);
      font-family: var(--mm-font-sans);
      font-size: 15px;
      font-weight: 700;
    }
    .calc-btn.save-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .details-toggle-bar {
      display: flex;
    }
    .details-toggle-btn {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 9px 12px;
      border-radius: 10px;
      border: 1px dashed var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .details-toggle-btn > ion-icon:first-child {
      color: var(--mm-accent-readable);
      font-size: 16px;
    }
    .details-sum-chip {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      color: var(--mm-accent-readable);
    }
    .linked-split-card {
      padding: 10px 12px;
      border-radius: 14px;
      border: 1px solid color-mix(in srgb, #7c3aed 28%, var(--mm-border));
      background: color-mix(in srgb, #7c3aed 6%, var(--mm-surface-elevated));
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .linked-split-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .linked-split-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      font-weight: 800;
      color: var(--mm-accent-readable);
    }
    .linked-split-sub {
      font-size: 12px;
    }
    .linked-split-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 2px;
    }
    .details-toggle-btn .chevron {
      margin-left: auto;
      color: var(--mm-text-muted);
    }
  `]
})
export class TransactionModalComponent implements OnInit {
  private readonly modalCtrl = inject(ModalController);
  private readonly alertCtrl = inject(AlertController);
  private readonly toastCtrl = inject(ToastController);
  private readonly router = inject(Router);
  readonly store = inject(FinanceStore);

  private initialNote = '';
  private initialCategoryId = '';
  private initialAccountId = '';

  @Input() existing?: Transaction;
  @Input() presetAccountId?: string;
  @Input() presetToAccountId?: string;
  @Input() presetAmountMinor?: number;
  @Input() presetNote?: string;
  @Input() presetType?: TransactionType;
  @Input() presetDraft?: CapturedDraft;

  readonly txType = signal<TransactionType>('expense');
  readonly accountId = signal<string>('');
  readonly toAccountId = signal<string>('');
  readonly categoryId = signal<string>('');
  readonly note = signal<string>('');
  readonly occurredAtLocal = signal<string>(toLocalInputValue(new Date()));
  readonly expression = signal<string>('');
  readonly showCategoryGrid = signal<boolean>(false);
  readonly items = signal<TransactionLineItem[]>([]);
  readonly showItemsEditor = signal<boolean>(false);
  readonly autoSyncItemsTotal = signal<boolean>(true);

  readonly itemsTotalMinor = computed(() => computeLineItemsTotalMinor(this.items()));
  readonly linkedSplit = computed(() =>
    this.existing ? this.store.getLinkedSplitExpense(this.existing.id) : null
  );

  readonly availableCategories = computed(() =>
    this.txType() === 'income' ? this.store.incomeCategories() : this.store.expenseCategories()
  );

  readonly selectedCategory = computed(() =>
    this.availableCategories().find((c) => c.id === this.categoryId()) ?? null
  );

  readonly evaluatedMinor = computed(() => {
    const res = evaluateCalculatorExpression(this.expression());
    if (res === null || res <= 0) return 0;
    return parseMajorToMinor(res, this.store.settings().decimalPlaces);
  });

  readonly canSave = computed(() => {
    if (this.evaluatedMinor() <= 0 || !this.accountId()) return false;
    if (this.txType() === 'transfer') {
      return Boolean(this.toAccountId() && this.toAccountId() !== this.accountId());
    }
    return Boolean(this.categoryId());
  });

  ngOnInit(): void {
    const accounts = this.store.activeAccounts();
    if (this.existing) {
      this.txType.set(this.existing.type);
      this.accountId.set(this.existing.accountId);
      this.toAccountId.set(this.existing.toAccountId ?? accounts.find((a) => a.id !== this.existing!.accountId)?.id ?? '');
      this.categoryId.set(this.existing.categoryId ?? '');
      this.note.set(this.existing.note);
      this.occurredAtLocal.set(toLocalInputValue(new Date(this.existing.occurredAt)));
      this.expression.set(String(minorToMajor(this.existing.amountMinor, this.store.settings().decimalPlaces)));
      this.showCategoryGrid.set(false);
      this.autoSyncItemsTotal.set(shouldAutoSyncLineItems(this.existing.amountMinor, this.existing.items));
      if (this.existing.items && this.existing.items.length > 0) {
        this.items.set([...this.existing.items]);
        this.showItemsEditor.set(true);
      }
      this.initialNote = this.existing.note;
      this.initialCategoryId = this.existing.categoryId ?? '';
      this.initialAccountId = this.existing.accountId;
    } else if (this.presetDraft) {
      this.txType.set(this.presetDraft.type);
      this.accountId.set(this.presetDraft.accountId || accounts[0]?.id || '');
      this.toAccountId.set(this.presetDraft.toAccountId ?? accounts.find((a) => a.id !== this.presetDraft!.accountId)?.id ?? '');
      this.categoryId.set(this.presetDraft.categoryId ?? this.availableCategories()[0]?.id ?? '');
      this.note.set(this.presetDraft.note);
      this.occurredAtLocal.set(toLocalInputValue(new Date(this.presetDraft.occurredAt)));
      this.expression.set(String(minorToMajor(this.presetDraft.amountMinor, this.store.settings().decimalPlaces)));
      this.autoSyncItemsTotal.set(shouldAutoSyncLineItems(this.presetDraft.amountMinor, this.presetDraft.items));
      if (this.presetDraft.items && this.presetDraft.items.length > 0) {
        this.items.set([...this.presetDraft.items]);
        this.showItemsEditor.set(true);
      }
      this.showCategoryGrid.set(false);
      this.initialNote = this.presetDraft.note;
      this.initialCategoryId = this.categoryId();
      this.initialAccountId = this.accountId();
    } else {
      this.txType.set(this.presetType ?? 'expense');
      const firstAcc = this.presetAccountId ?? accounts[0]?.id ?? '';
      this.accountId.set(firstAcc);
      this.toAccountId.set(
        this.presetToAccountId ?? accounts.find((a) => a.id !== firstAcc)?.id ?? ''
      );
      if (this.presetAmountMinor && this.presetAmountMinor > 0) {
        this.expression.set(
          String(minorToMajor(this.presetAmountMinor, this.store.settings().decimalPlaces))
        );
        this.autoSyncItemsTotal.set(false);
      }
      if (this.presetNote) {
        this.note.set(this.presetNote);
      }
      const cats = this.availableCategories();
      this.categoryId.set(cats[0]?.id ?? '');
    }
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    if (/^[0-9.]$/.test(event.key)) {
      event.preventDefault();
      this.appendChar(event.key);
    } else if (event.key === '+' || event.key === '-') {
      event.preventDefault();
      this.appendOp(event.key);
    } else if (event.key === '*') {
      event.preventDefault();
      this.appendOp('×');
    } else if (event.key === '/') {
      event.preventDefault();
      this.appendOp('÷');
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      this.backspace();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (/[+\-×÷]/.test(this.expression())) {
        this.evaluateNow();
      } else if (this.canSave()) {
        void this.save();
      }
    }
  }

  onTypeChange(value: unknown): void {
    if (value !== 'income' && value !== 'expense' && value !== 'transfer') return;
    this.txType.set(value);
    if (value !== 'transfer') {
      const cats = this.availableCategories();
      if (!cats.some((c) => c.id === this.categoryId())) {
        this.categoryId.set(cats[0]?.id ?? '');
      }
    } else if (!this.toAccountId() || this.toAccountId() === this.accountId()) {
      const alt = this.store.activeAccounts().find((a) => a.id !== this.accountId());
      this.toAccountId.set(alt?.id ?? '');
    }
  }

  pickCategory(id: string): void {
    this.categoryId.set(id);
    this.showCategoryGrid.set(false);
  }

  toggleItemsEditor(): void {
    const next = !this.showItemsEditor();
    this.showItemsEditor.set(next);
    if (next && this.items().length === 0) {
      this.autoSyncItemsTotal.set(shouldAutoSyncLineItems(this.evaluatedMinor(), []));
    }
  }

  onItemsChange(nextItems: TransactionLineItem[]): void {
    this.items.set(nextItems);
  }

  applyItemsTotal(totalMinor: number): void {
    if (totalMinor <= 0) return;
    this.expression.set(String(minorToMajor(totalMinor, this.store.settings().decimalPlaces)));
  }

  appendChar(ch: string): void {
    this.expression.update((e) => {
      if (ch === '.') {
        const lastSegment = e.split(/[+\-×÷]/).pop() ?? '';
        if (lastSegment.includes('.')) return e;
        return e === '' ? '0.' : e + '.';
      }
      return e === '0' ? ch : e + ch;
    });
  }

  appendOp(op: '+' | '-' | '×' | '÷'): void {
    this.expression.update((e) => {
      if (!e) return op === '-' ? '-' : '';
      if (/[+\-×÷]$/.test(e)) {
        return e.slice(0, -1) + op;
      }
      return e + op;
    });
  }

  backspace(): void {
    this.expression.update((e) => e.slice(0, -1));
  }

  clearExpr(): void {
    this.expression.set('');
  }

  evaluateNow(): void {
    const val = evaluateCalculatorExpression(this.expression());
    if (val !== null) {
      this.expression.set(val === 0 ? '' : String(val));
    }
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    const occurredAt = new Date(this.occurredAtLocal()).toISOString();
    const cleanNote = this.note().trim();
    const catId = this.txType() === 'transfer' ? null : this.categoryId();
    const accId = this.accountId();

    const saved = await this.store.saveTransaction({
      id: this.existing?.id,
      type: this.txType(),
      amountMinor: this.evaluatedMinor(),
      accountId: accId,
      toAccountId: this.txType() === 'transfer' ? this.toAccountId() : null,
      categoryId: catId,
      note: cleanNote,
      occurredAt,
      items: this.items()
    });

    if (this.txType() !== 'transfer' && (this.existing || this.presetDraft)) {
      const changed =
        cleanNote !== this.initialNote ||
        (catId ?? '') !== this.initialCategoryId ||
        accId !== this.initialAccountId;

      if (changed) {
        const rawSource =
          this.presetDraft?.rawText ||
          this.presetDraft?.merchant ||
          this.initialNote ||
          cleanNote;
        const learned = await this.store.learnMerchantRuleFromCorrection({
          rawSource,
          cleanName: cleanNote || rawSource,
          categoryId: catId,
          accountId: accId
        });
        if (learned) {
          if (this.presetDraft) {
            await this.store.recordRuleMatchAndAutoSplit(saved, learned);
          }
          const toast = await this.toastCtrl.create({
            message: `Learned rule: "${learned.matchPattern}" → ${learned.cleanName}`,
            duration: 2000,
            position: 'bottom'
          });
          await toast.present();
        }
      } else if (this.presetDraft) {
        const matchedRule = matchMerchantRule(
          `${this.presetDraft.rawText} ${this.presetDraft.merchant} ${cleanNote}`,
          this.store.activeMerchantRules()
        );
        if (matchedRule) {
          await this.store.recordRuleMatchAndAutoSplit(saved, matchedRule);
        }
      }
    }

    await this.modalCtrl.dismiss(saved, 'saved');
  }

  async deleteExisting(): Promise<void> {
    if (!this.existing) return;
    await this.store.deleteTransaction(this.existing.id);
    await this.modalCtrl.dismiss(null, 'deleted');
  }

  async openSplitWithFriends(): Promise<void> {
    const catName =
      this.store.activeCategories().find((c) => c.id === this.categoryId())?.name ?? 'Shared Expense';
    const modal = await this.modalCtrl.create({
      component: SplitExpenseModalComponent,
      componentProps: {
        presetTitle: this.note().trim() || catName,
        presetAmountMinor: this.evaluatedMinor(),
        presetItems: this.items(),
        presetAccountId: this.accountId(),
        presetCategoryId: this.categoryId(),
        linkedTransactionId: this.existing?.id ?? null
      }
    });
    await modal.present();
  }

  async editLinkedSplit(): Promise<void> {
    const split = this.linkedSplit();
    if (!split) return;
    const modal = await this.modalCtrl.create({
      component: SplitExpenseModalComponent,
      componentProps: { existing: split }
    });
    await modal.present();
  }

  async goToSplits(): Promise<void> {
    await this.modalCtrl.dismiss(null, 'cancel');
    await this.router.navigateByUrl('/tabs/splits');
  }

  async removeLinkedSplit(): Promise<void> {
    const split = this.linkedSplit();
    if (!split) return;
    const alert = await this.alertCtrl.create({
      header: 'Remove Splitwise Entry?',
      message: `Remove "${split.title}" from Splitwise?`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Keep Record, Remove Split',
          handler: () => {
            void this.store.deleteSplitExpense(split.id, { alsoDeleteLinkedTransaction: false });
          }
        },
        {
          text: 'Delete Both',
          role: 'destructive',
          handler: () => {
            void this.store
              .deleteSplitExpense(split.id, { alsoDeleteLinkedTransaction: true })
              .then(() => this.modalCtrl.dismiss(null, 'deleted'));
          }
        }
      ]
    });
    await alert.present();
  }

  async cancel(): Promise<void> {
    await this.modalCtrl.dismiss(null, 'cancel');
  }
}

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
