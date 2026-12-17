import { computed, inject, Injectable, signal } from '@angular/core';
import {
  Account,
  AccountKind,
  advanceRecurringIsoDate,
  allocateEqualMinor,
  AppSettings,
  BackupPayload,
  Budget,
  CapturedDraft,
  CaptureSource,
  Category,
  CategoryType,
  cleanMerchantName,
  computeActiveGoalMonthlyReserveMinor,
  computeCreditCardSummary,
  computeDedupeHash,
  computeLineItemsTotalMinor,
  computePairwiseBalancesForSelf,
  computeSafeToSpend,
  computeSimplifiedDebts,
  computeUpcomingRecurringExpenseMinor,
  CreditCardSummary,
  DateRange,
  DebtTransfer,
  extractLearnPattern,
  findExactDuplicateMatch,
  findSelfTransferCounterpart,
  formatMinorAmount,
  formatPeriodLabel,
  getMonthKey,
  getPeriodRange,
  GoalPot,
  GoalPotContribution,
  isCardBillPaymentText,
  isCreditCardAccount,
  matchAccountForText,
  matchCategoryForText,
  matchMerchantRule,
  MerchantRule,
  migrateLegacySettings,
  normalizeBackupPayloadForRestore,
  normalizeLineItems,
  parseTransactionText,
  PeriodGranularity,
  RecurringFrequency,
  RecurringRule,
  shiftPeriodAnchor,
  SplitExpense,
  SplitGroup,
  SplitItemAssignment,
  SplitMember,
  SplitMode,
  SplitPayer,
  SplitShare,
  SyncChangeSet,
  Transaction,
  TransactionLineItem,
  TransactionType
} from '@fynvo/shared';
import { createDefaultSettings, createSeedAccounts, createSeedCategories, createUuid } from './seed';
import { StorageService } from './storage.service';
import { ThemeService } from './theme.service';

export interface AccountWithBalance extends Account {
  balanceMinor: number;
  transactionCount: number;
  creditCardSummary: CreditCardSummary | null;
}

export interface CategoryBreakdownItem {
  category: Category;
  totalMinor: number;
  percentage: number;
  transactionCount: number;
}

export interface BudgetProgressItem {
  budget: Budget | null;
  category: Category;
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  ratio: number;
}

@Injectable({ providedIn: 'root' })
export class FinanceStore {
  private readonly storage = inject(StorageService);
  private readonly theme = inject(ThemeService);

  private readonly _initialized = signal(false);
  private readonly _accounts = signal<Account[]>([]);
  private readonly _categories = signal<Category[]>([]);
  private readonly _transactions = signal<Transaction[]>([]);
  private readonly _budgets = signal<Budget[]>([]);
  private readonly _recurringRules = signal<RecurringRule[]>([]);
  private readonly _capturedDrafts = signal<CapturedDraft[]>([]);
  private readonly _splitMembers = signal<SplitMember[]>([]);
  private readonly _splitGroups = signal<SplitGroup[]>([]);
  private readonly _splitExpenses = signal<SplitExpense[]>([]);
  private readonly _merchantRules = signal<MerchantRule[]>([]);
  private readonly _goalPots = signal<GoalPot[]>([]);
  private readonly _settings = signal<AppSettings>(createDefaultSettings());

  readonly periodGranularity = signal<PeriodGranularity>('monthly');
  readonly periodAnchor = signal<Date>(new Date());
  readonly customRange = signal<DateRange | undefined>(undefined);
  readonly searchQuery = signal<string>('');
  readonly filterAccountId = signal<string | null>(null);
  readonly filterCategoryId = signal<string | null>(null);
  readonly filterType = signal<TransactionType | null>(null);
  readonly filterSplitOnly = signal<boolean>(false);

  readonly initialized = this._initialized.asReadonly();
  readonly settings = this._settings.asReadonly();

  readonly allAccountsRaw = this._accounts.asReadonly();
  readonly allCategoriesRaw = this._categories.asReadonly();
  readonly allTransactionsRaw = this._transactions.asReadonly();
  readonly allBudgetsRaw = this._budgets.asReadonly();

  readonly activeAccounts = computed(() =>
    this._accounts()
      .filter((a) => !a.deletedAt)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  );

  readonly activeCategories = computed(() =>
    this._categories()
      .filter((c) => !c.deletedAt)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  );

  readonly expenseCategories = computed(() => this.activeCategories().filter((c) => c.type === 'expense'));
  readonly incomeCategories = computed(() => this.activeCategories().filter((c) => c.type === 'income'));

  readonly activeTransactions = computed(() =>
    this._transactions()
      .filter((t) => !t.deletedAt)
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
  );

  readonly activeBudgets = computed(() => this._budgets().filter((b) => !b.deletedAt));

  readonly activeSplitMembers = computed(() =>
    this._splitMembers()
      .filter((m) => !m.deletedAt)
      .sort((a, b) => {
        if (Boolean(a.isSelf) !== Boolean(b.isSelf)) return a.isSelf ? -1 : 1;
        return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
      })
  );

  readonly selfSplitMember = computed(
    () => this.activeSplitMembers().find((m) => m.isSelf) ?? null
  );

  readonly selfSplitMemberId = computed(() => this.selfSplitMember()?.id ?? 'member-self');

  readonly otherSplitMembers = computed(() =>
    this.activeSplitMembers().filter((m) => m.id !== this.selfSplitMemberId())
  );

  readonly activeSplitGroups = computed(() =>
    this._splitGroups()
      .filter((g) => !g.deletedAt)
      .sort((a, b) => a.name.localeCompare(b.name))
  );

  readonly activeSplitExpenses = computed(() =>
    this._splitExpenses()
      .filter((e) => !e.deletedAt)
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
  );

  readonly splitExpenseByLinkedTxId = computed(() => {
    const map = new Map<string, SplitExpense>();
    for (const exp of this.activeSplitExpenses()) {
      if (exp.linkedTransactionId) {
        map.set(exp.linkedTransactionId, exp);
      }
    }
    return map;
  });

  readonly splitBalancesByMember = computed(() => {
    const map = new Map<string, number>();
    for (const pair of computePairwiseBalancesForSelf(
      this.activeSplitExpenses(),
      this.selfSplitMemberId()
    )) {
      map.set(pair.memberId, pair.netMinor);
    }
    return map;
  });

  readonly splitOwedToYouMinor = computed(() => {
    let total = 0;
    for (const net of this.splitBalancesByMember().values()) {
      if (net > 0) total += net;
    }
    return total;
  });

  readonly splitYouOweMinor = computed(() => {
    let total = 0;
    for (const net of this.splitBalancesByMember().values()) {
      if (net < 0) total += Math.abs(net);
    }
    return total;
  });

  readonly splitNetMinor = computed(() => this.splitOwedToYouMinor() - this.splitYouOweMinor());

  readonly activeMerchantRules = computed(() =>
    this._merchantRules()
      .filter((r) => !r.deletedAt)
      .sort(
        (a, b) =>
          b.hitCount - a.hitCount ||
          b.matchPattern.length - a.matchPattern.length ||
          a.cleanName.localeCompare(b.cleanName)
      )
  );

  readonly activeRecurringRules = computed(() =>
    this._recurringRules()
      .filter((r) => !r.deletedAt)
      .sort((a, b) => new Date(a.nextRunAt).getTime() - new Date(b.nextRunAt).getTime())
  );

  readonly activeGoalPots = computed(() =>
    this._goalPots()
      .filter((g) => !g.deletedAt && !g.isArchived)
      .sort((a, b) => {
        const aDone = a.savedMinor >= a.targetMinor ? 1 : 0;
        const bDone = b.savedMinor >= b.targetMinor ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return b.updatedAt.localeCompare(a.updatedAt);
      })
  );

  readonly archivedGoalPots = computed(() =>
    this._goalPots()
      .filter((g) => !g.deletedAt && g.isArchived)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  );

  readonly totalGoalSavedMinor = computed(() =>
    this.activeGoalPots().reduce((sum, g) => sum + Math.max(0, g.savedMinor), 0)
  );

  readonly totalGoalTargetMinor = computed(() =>
    this.activeGoalPots().reduce((sum, g) => sum + Math.max(0, g.targetMinor), 0)
  );

  readonly pendingDrafts = computed(() =>
    [...this._capturedDrafts()].sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
    )
  );

  readonly activePeriodRange = computed(() =>
    getPeriodRange(
      this.periodAnchor(),
      this.periodGranularity(),
      this._settings().firstDayOfWeek,
      this.customRange()
    )
  );

  readonly periodLabel = computed(() =>
    formatPeriodLabel(
      this.periodAnchor(),
      this.periodGranularity(),
      this._settings().firstDayOfWeek,
      this.customRange()
    )
  );

  readonly periodTransactions = computed(() => {
    const range = this.activePeriodRange();
    const list = this.activeTransactions();
    if (!range) return list;
    const startMs = range.start.getTime();
    const endMs = range.end.getTime();
    return list.filter((t) => {
      const ts = new Date(t.occurredAt).getTime();
      return ts >= startMs && ts <= endMs;
    });
  });

  readonly filteredPeriodTransactions = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const accountFilter = this.filterAccountId();
    const categoryFilter = this.filterCategoryId();
    const typeFilter = this.filterType();
    const splitOnly = this.filterSplitOnly();

    const accountMap = new Map(this.activeAccounts().map((a) => [a.id, a]));
    const categoryMap = new Map(this.activeCategories().map((c) => [c.id, c]));
    const splitMap = this.splitExpenseByLinkedTxId();
    const groupMap = new Map(this.activeSplitGroups().map((g) => [g.id, g]));

    return this.periodTransactions().filter((t) => {
      if (typeFilter && t.type !== typeFilter) return false;
      if (accountFilter && t.accountId !== accountFilter && t.toAccountId !== accountFilter) return false;
      if (categoryFilter && t.categoryId !== categoryFilter) return false;
      const linkedSplit = splitMap.get(t.id);
      if (splitOnly && !linkedSplit) return false;
      if (query) {
        const catName = t.categoryId ? categoryMap.get(t.categoryId)?.name.toLowerCase() ?? '' : 'transfer';
        const accName = accountMap.get(t.accountId)?.name.toLowerCase() ?? '';
        const toAccName = t.toAccountId ? accountMap.get(t.toAccountId)?.name.toLowerCase() ?? '' : '';
        const note = t.note.toLowerCase();
        const amountStr = String(t.amountMinor / Math.pow(10, this._settings().decimalPlaces));
        const splitSearch = linkedSplit
          ? `split splitwise ${linkedSplit.title.toLowerCase()} ${
              linkedSplit.groupId ? (groupMap.get(linkedSplit.groupId)?.name.toLowerCase() ?? '') : '1-on-1'
            }`
          : '';
        if (
          !catName.includes(query) &&
          !accName.includes(query) &&
          !toAccName.includes(query) &&
          !note.includes(query) &&
          !amountStr.includes(query) &&
          !splitSearch.includes(query)
        ) {
          return false;
        }
      }
      return true;
    });
  });

  readonly periodTotals = computed(() => {
    let incomeMinor = 0;
    let expenseMinor = 0;
    for (const tx of this.filteredPeriodTransactions()) {
      if (tx.type === 'income') incomeMinor += tx.amountMinor;
      else if (tx.type === 'expense') expenseMinor += tx.amountMinor;
    }
    return {
      incomeMinor,
      expenseMinor,
      netMinor: incomeMinor - expenseMinor
    };
  });

  readonly accountsWithBalances = computed<AccountWithBalance[]>(() => {
    const balances = new Map<string, number>();
    const counts = new Map<string, number>();

    for (const acc of this.activeAccounts()) {
      balances.set(acc.id, acc.initialBalanceMinor);
      counts.set(acc.id, 0);
    }

    for (const tx of this.activeTransactions()) {
      counts.set(tx.accountId, (counts.get(tx.accountId) ?? 0) + 1);
      if (tx.type === 'income') {
        balances.set(tx.accountId, (balances.get(tx.accountId) ?? 0) + tx.amountMinor);
      } else if (tx.type === 'expense') {
        balances.set(tx.accountId, (balances.get(tx.accountId) ?? 0) - tx.amountMinor);
      } else if (tx.type === 'transfer') {
        balances.set(tx.accountId, (balances.get(tx.accountId) ?? 0) - tx.amountMinor);
        if (tx.toAccountId) {
          balances.set(tx.toAccountId, (balances.get(tx.toAccountId) ?? 0) + tx.amountMinor);
          counts.set(tx.toAccountId, (counts.get(tx.toAccountId) ?? 0) + 1);
        }
      }
    }

    const now = new Date();
    const activeTx = this.activeTransactions();
    return this.activeAccounts().map((acc) => {
      const balanceMinor = balances.get(acc.id) ?? acc.initialBalanceMinor;
      return {
        ...acc,
        balanceMinor,
        transactionCount: counts.get(acc.id) ?? 0,
        creditCardSummary: isCreditCardAccount(acc)
          ? computeCreditCardSummary(acc, balanceMinor, activeTx, now)
          : null
      };
    });
  });

  readonly creditCardAccounts = computed(() =>
    this.accountsWithBalances().filter((a) => isCreditCardAccount(a))
  );

  readonly standardAccounts = computed(() =>
    this.accountsWithBalances().filter((a) => !isCreditCardAccount(a))
  );

  readonly totalCreditDebtMinor = computed(() =>
    this.creditCardAccounts().reduce(
      (sum, a) => sum + (a.creditCardSummary?.outstandingMinor ?? 0),
      0
    )
  );

  readonly totalCreditLimitMinor = computed(() =>
    this.creditCardAccounts().reduce(
      (sum, a) => sum + (a.creditCardSummary?.creditLimitMinor ?? 0),
      0
    )
  );

  readonly creditCardAlerts = computed(() =>
    this.creditCardAccounts().filter(
      (a) =>
        a.creditCardSummary &&
        (a.creditCardSummary.overThirtyPercent ||
          a.creditCardSummary.isDueSoon ||
          a.creditCardSummary.isOverdue)
    )
  );

  readonly totalNetWorthMinor = computed(() =>
    this.accountsWithBalances()
      .filter((a) => a.includeInTotal)
      .reduce((sum, a) => sum + a.balanceMinor, 0)
  );

  readonly activeMonthKey = computed(() => getMonthKey(this.periodAnchor()));

  readonly budgetProgress = computed<BudgetProgressItem[]>(() => {
    const monthKey = this.activeMonthKey();
    const budgetsForMonth = new Map(
      this.activeBudgets()
        .filter((b) => b.monthKey === monthKey)
        .map((b) => [b.categoryId, b])
    );

    const spentByCategory = new Map<string, number>();
    for (const tx of this.activeTransactions()) {
      if (tx.type !== 'expense' || !tx.categoryId) continue;
      const txMonth = getMonthKey(new Date(tx.occurredAt));
      if (txMonth !== monthKey) continue;
      spentByCategory.set(tx.categoryId, (spentByCategory.get(tx.categoryId) ?? 0) + tx.amountMinor);
    }

    return this.expenseCategories().map((category) => {
      const budget = budgetsForMonth.get(category.id) ?? null;
      const limitMinor = budget?.limitMinor ?? 0;
      const spentMinor = spentByCategory.get(category.id) ?? 0;
      const remainingMinor = limitMinor - spentMinor;
      const ratio = limitMinor > 0 ? spentMinor / limitMinor : 0;
      return {
        budget,
        category,
        limitMinor,
        spentMinor,
        remainingMinor,
        ratio
      };
    });
  });

  readonly safeToSpend = computed(() => {
    const now = new Date();
    const currentMonthKey = getMonthKey(now);
    const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;

    let monthIncomeMinor = 0;
    let monthExpenseMinor = 0;
    let todayExpenseMinor = 0;
    for (const tx of this.activeTransactions()) {
      const d = new Date(tx.occurredAt);
      if (getMonthKey(d) !== currentMonthKey) continue;
      if (tx.type === 'income') {
        monthIncomeMinor += tx.amountMinor;
      } else if (tx.type === 'expense') {
        monthExpenseMinor += tx.amountMinor;
        if (`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` === todayKey) {
          todayExpenseMinor += tx.amountMinor;
        }
      }
    }

    const totalBudgetedMinor = this.activeBudgets()
      .filter((b) => b.monthKey === currentMonthKey && b.limitMinor > 0)
      .reduce((sum, b) => sum + b.limitMinor, 0);

    const upcomingRecurringExpensesMinor = computeUpcomingRecurringExpenseMinor(
      this.activeRecurringRules(),
      now
    );
    const monthlyGoalReserveMinor = computeActiveGoalMonthlyReserveMinor(this.activeGoalPots());
    const cfg = this._settings();

    return computeSafeToSpend({
      now,
      monthIncomeMinor,
      monthExpenseMinor,
      todayExpenseMinor,
      totalBudgetedMinor,
      customBaseMinor: cfg.monthlySafeSpendBaseMinor ?? null,
      upcomingRecurringExpensesMinor,
      monthlyGoalReserveMinor,
      includeGoalReserve: cfg.includeGoalReserveInSafeSpend ?? true,
      includeRecurringBills: cfg.includeRecurringBillsInSafeSpend ?? true
    });
  });

  async init(): Promise<void> {
    if (this._initialized()) return;

    const [
      accounts,
      categories,
      transactions,
      budgets,
      recurringRules,
      capturedDrafts,
      splitMembers,
      splitGroups,
      splitExpenses,
      merchantRules,
      goalPots,
      savedSettings
    ] = await Promise.all([
      this.storage.getAll<Account>('accounts'),
      this.storage.getAll<Category>('categories'),
      this.storage.getAll<Transaction>('transactions'),
      this.storage.getAll<Budget>('budgets'),
      this.storage.getAll<RecurringRule>('recurring_rules'),
      this.storage.getAll<CapturedDraft>('captured_drafts'),
      this.storage.getAll<SplitMember>('split_members'),
      this.storage.getAll<SplitGroup>('split_groups'),
      this.storage.getAll<SplitExpense>('split_expenses'),
      this.storage.getAll<MerchantRule>('merchant_rules'),
      this.storage.getAll<GoalPot>('goal_pots'),
      this.storage.getSettings()
    ]);

    const nowIso = new Date().toISOString();
    let finalAccounts = accounts;
    let finalCategories = categories;
    let finalSplitMembers = splitMembers;

    if (accounts.length === 0) {
      finalAccounts = createSeedAccounts(nowIso);
      await this.storage.putMany('accounts', finalAccounts);
    }

    if (categories.length === 0) {
      finalCategories = createSeedCategories(nowIso);
      await this.storage.putMany('categories', finalCategories);
    }

    if (!finalSplitMembers.some((m) => !m.deletedAt && m.isSelf)) {
      const selfMember: SplitMember = {
        id: 'member-self',
        name: 'You',
        isSelf: true,
        sortOrder: 0,
        updatedAt: nowIso,
        deletedAt: null
      };
      finalSplitMembers = [...finalSplitMembers, selfMember];
      await this.storage.putOne('split_members', selfMember);
    }

    const finalSettings = migrateLegacySettings(savedSettings, createDefaultSettings());
    if (!savedSettings || Boolean(savedSettings.passcodeHash && finalSettings.deviceLockEnabled)) {
      await this.storage.saveSettings(finalSettings);
    }

    this._accounts.set(finalAccounts);
    this._categories.set(finalCategories);
    this._transactions.set(transactions);
    this._budgets.set(budgets);
    this._recurringRules.set(recurringRules);
    this._capturedDrafts.set(capturedDrafts);
    this._splitMembers.set(finalSplitMembers);
    this._splitGroups.set(splitGroups);
    this._splitExpenses.set(splitExpenses);
    this._merchantRules.set(merchantRules);
    this._goalPots.set(goalPots);
    this._settings.set(finalSettings);
    this.theme.applyMode(
      finalSettings.themeMode,
      finalSettings.accentColor,
      finalSettings.fontFamily,
      finalSettings.fontScale
    );
    this._initialized.set(true);

    await this.processDueRecurringRules();
  }

  formatMoney(amountMinor: number, showPlusSign = false): string {
    const s = this._settings();
    return formatMinorAmount(amountMinor, {
      symbol: s.currencySymbol,
      position: s.currencyPosition,
      decimalPlaces: s.decimalPlaces,
      currencyCode: s.currencyCode,
      showPlusSign
    });
  }

  shiftPeriod(delta: -1 | 1): void {
    this.periodAnchor.set(shiftPeriodAnchor(this.periodAnchor(), this.periodGranularity(), delta));
  }

  setGranularity(granularity: PeriodGranularity): void {
    this.periodGranularity.set(granularity);
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.filterAccountId.set(null);
    this.filterCategoryId.set(null);
    this.filterType.set(null);
    this.filterSplitOnly.set(false);
  }

  getCategoryBreakdown(type: CategoryType): CategoryBreakdownItem[] {
    const categories = new Map(this.activeCategories().filter((c) => c.type === type).map((c) => [c.id, c]));
    const totals = new Map<string, { total: number; count: number }>();

    let grandTotal = 0;
    for (const tx of this.periodTransactions()) {
      if (tx.type !== type || !tx.categoryId) continue;
      if (!categories.has(tx.categoryId)) continue;
      const entry = totals.get(tx.categoryId) ?? { total: 0, count: 0 };
      entry.total += tx.amountMinor;
      entry.count += 1;
      totals.set(tx.categoryId, entry);
      grandTotal += tx.amountMinor;
    }

    return Array.from(totals.entries())
      .map(([catId, stat]) => ({
        category: categories.get(catId)!,
        totalMinor: stat.total,
        percentage: grandTotal > 0 ? (stat.total / grandTotal) * 100 : 0,
        transactionCount: stat.count
      }))
      .sort((a, b) => b.totalMinor - a.totalMinor);
  }

  async saveTransaction(input: {
    id?: string;
    type: TransactionType;
    amountMinor: number;
    accountId: string;
    toAccountId: string | null;
    categoryId: string | null;
    note: string;
    occurredAt: string;
    items?: TransactionLineItem[];
    externalRef?: string | null;
    captureFingerprint?: string | null;
  }): Promise<Transaction> {
    const nowIso = new Date().toISOString();
    const existing = input.id ? this._transactions().find((t) => t.id === input.id) : undefined;
    const resolvedItems =
      input.items !== undefined ? normalizeLineItems(input.items) : existing?.items;
    const externalRef =
      input.externalRef !== undefined ? input.externalRef : (existing?.externalRef ?? null);
    const captureFingerprint =
      input.captureFingerprint !== undefined
        ? input.captureFingerprint
        : (existing?.captureFingerprint ?? null);
    const record: Transaction = {
      id: input.id ?? createUuid(),
      type: input.type,
      amountMinor: Math.max(0, Math.round(input.amountMinor)),
      accountId: input.accountId,
      toAccountId: input.type === 'transfer' ? input.toAccountId : null,
      categoryId: input.type === 'transfer' ? null : input.categoryId,
      note: input.note.trim(),
      occurredAt: input.occurredAt,
      ...(resolvedItems && resolvedItems.length > 0 ? { items: resolvedItems } : {}),
      ...(externalRef ? { externalRef } : {}),
      ...(captureFingerprint ? { captureFingerprint } : {}),
      updatedAt: nowIso,
      deletedAt: null
    };

    await this.storage.putOne('transactions', record);
    this._transactions.update((list) => upsertItem(list, record));
    return record;
  }

  async upsertTransactionItem(
    txId: string,
    item: Omit<TransactionLineItem, 'id'> & { id?: string },
    syncTotal = true
  ): Promise<Transaction | null> {
    const existing = this._transactions().find((t) => !t.deletedAt && t.id === txId);
    if (!existing) return null;

    const cleanTitle = item.title.trim();
    const amountMinor = Math.max(0, Math.round(item.amountMinor));
    if (!cleanTitle || amountMinor <= 0) return existing;

    const nextItem: TransactionLineItem = {
      id: item.id || createUuid(),
      title: cleanTitle,
      amountMinor,
      quantity:
        typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0
          ? Math.round(item.quantity * 100) / 100
          : 1,
      ...(item.note?.trim() ? { note: item.note.trim() } : {})
    };

    const currentItems = existing.items ?? [];
    const idx = currentItems.findIndex((x) => x.id === nextItem.id);
    const nextItems =
      idx === -1
        ? [...currentItems, nextItem]
        : currentItems.map((x, i) => (i === idx ? nextItem : x));

    const itemsTotal = computeLineItemsTotalMinor(nextItems);
    const nextAmountMinor = syncTotal && itemsTotal > 0 ? itemsTotal : existing.amountMinor;

    return this.saveTransaction({
      id: existing.id,
      type: existing.type,
      amountMinor: nextAmountMinor,
      accountId: existing.accountId,
      toAccountId: existing.toAccountId,
      categoryId: existing.categoryId,
      note: existing.note,
      occurredAt: existing.occurredAt,
      items: nextItems
    });
  }

  async deleteTransactionItem(
    txId: string,
    itemId: string,
    syncTotal = true
  ): Promise<Transaction | null> {
    const existing = this._transactions().find((t) => !t.deletedAt && t.id === txId);
    if (!existing) return null;

    const nextItems = (existing.items ?? []).filter((x) => x.id !== itemId);
    const itemsTotal = computeLineItemsTotalMinor(nextItems);
    const nextAmountMinor = syncTotal && nextItems.length > 0 && itemsTotal > 0 ? itemsTotal : existing.amountMinor;

    return this.saveTransaction({
      id: existing.id,
      type: existing.type,
      amountMinor: nextAmountMinor,
      accountId: existing.accountId,
      toAccountId: existing.toAccountId,
      categoryId: existing.categoryId,
      note: existing.note,
      occurredAt: existing.occurredAt,
      items: nextItems
    });
  }

  async deleteTransaction(id: string): Promise<void> {
    const existing = this._transactions().find((t) => t.id === id);
    if (!existing) return;
    const nowIso = new Date().toISOString();
    const tombstoned: Transaction = { ...existing, deletedAt: nowIso, updatedAt: nowIso };
    await this.storage.putOne('transactions', tombstoned);
    this._transactions.update((list) => upsertItem(list, tombstoned));
    await this.unlinkDeletedTransactionsFromSplits([id], nowIso);
  }

  async deleteTransactions(ids: readonly string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const idSet = new Set(ids);
    const nowIso = new Date().toISOString();
    const tombstoned = this._transactions()
      .filter((t) => !t.deletedAt && idSet.has(t.id))
      .map((t) => ({ ...t, deletedAt: nowIso, updatedAt: nowIso }));
    if (tombstoned.length === 0) return 0;

    await this.storage.putMany('transactions', tombstoned);
    this._transactions.update((list) => mergeMany(list, tombstoned));
    await this.unlinkDeletedTransactionsFromSplits(
      tombstoned.map((t) => t.id),
      nowIso
    );
    return tombstoned.length;
  }

  private async unlinkDeletedTransactionsFromSplits(
    txIds: readonly string[],
    nowIso = new Date().toISOString()
  ): Promise<void> {
    if (txIds.length === 0) return;
    const txSet = new Set(txIds);
    const affected = this._splitExpenses()
      .filter((e) => !e.deletedAt && e.linkedTransactionId && txSet.has(e.linkedTransactionId))
      .map((e) => ({ ...e, linkedTransactionId: null, updatedAt: nowIso }));
    if (affected.length === 0) return;

    await this.storage.putMany('split_expenses', affected);
    this._splitExpenses.update((list) => mergeMany(list, affected));
  }

  async saveRecurringRule(input: {
    id?: string;
    type: TransactionType;
    amountMinor: number;
    accountId: string;
    toAccountId: string | null;
    categoryId: string | null;
    note: string;
    frequency: RecurringFrequency;
    nextRunAt: string;
    autoCreate: boolean;
    isActive: boolean;
  }): Promise<RecurringRule> {
    const nowIso = new Date().toISOString();
    const record: RecurringRule = {
      id: input.id ?? createUuid(),
      type: input.type,
      amountMinor: Math.max(0, Math.round(input.amountMinor)),
      accountId: input.accountId,
      toAccountId: input.type === 'transfer' ? input.toAccountId : null,
      categoryId: input.type === 'transfer' ? null : input.categoryId,
      note: input.note.trim(),
      frequency: input.frequency,
      nextRunAt: input.nextRunAt,
      autoCreate: input.autoCreate,
      isActive: input.isActive,
      updatedAt: nowIso,
      deletedAt: null
    };
    await this.storage.putOne('recurring_rules', record);
    this._recurringRules.update((list) => upsertItem(list, record));
    await this.processDueRecurringRules();
    return record;
  }

  async deleteRecurringRule(id: string): Promise<void> {
    const existing = this._recurringRules().find((r) => r.id === id);
    if (!existing) return;
    const nowIso = new Date().toISOString();
    const tombstoned: RecurringRule = { ...existing, deletedAt: nowIso, updatedAt: nowIso };
    await this.storage.putOne('recurring_rules', tombstoned);
    this._recurringRules.update((list) => upsertItem(list, tombstoned));
  }

  async processDueRecurringRules(nowDate = new Date()): Promise<number> {
    const nowMs = nowDate.getTime();
    let postedCount = 0;

    for (const rule of this.activeRecurringRules()) {
      if (!rule.isActive) continue;
      let nextRun = rule.nextRunAt;
      let guard = 0;

      while (new Date(nextRun).getTime() <= nowMs && guard < 24) {
        guard += 1;
        if (rule.autoCreate) {
          await this.saveTransaction({
            type: rule.type,
            amountMinor: rule.amountMinor,
            accountId: rule.accountId,
            toAccountId: rule.toAccountId,
            categoryId: rule.categoryId,
            note: rule.note ? `${rule.note} (Recurring)` : 'Recurring entry',
            occurredAt: nextRun
          });
        } else {
          const draft: CapturedDraft = {
            id: createUuid(),
            source: 'recurring',
            rawText: rule.note || 'Scheduled recurring item',
            type: rule.type,
            amountMinor: rule.amountMinor,
            accountId: rule.accountId,
            toAccountId: rule.toAccountId,
            categoryId: rule.categoryId,
            merchant: rule.note || 'Recurring',
            note: rule.note ? `${rule.note} (Recurring)` : 'Recurring entry',
            occurredAt: nextRun,
            dedupeHash: computeDedupeHash(rule.type, rule.amountMinor, rule.note || rule.id, nextRun),
            confidence: 'high',
            createdAt: new Date().toISOString()
          };
          await this.storage.putOne('captured_drafts', draft);
          this._capturedDrafts.update((list) => upsertItem(list, draft));
        }
        postedCount += 1;
        nextRun = advanceRecurringIsoDate(nextRun, rule.frequency);
      }

      if (guard > 0) {
        const updatedRule: RecurringRule = {
          ...rule,
          nextRunAt: nextRun,
          updatedAt: new Date().toISOString()
        };
        await this.storage.putOne('recurring_rules', updatedRule);
        this._recurringRules.update((list) => upsertItem(list, updatedRule));
      }
    }

    return postedCount;
  }

  async ingestCapturedText(
    rawText: string,
    source: CaptureSource,
    occurredAtIso = new Date().toISOString()
  ): Promise<'saved' | 'draft' | 'duplicate' | 'ignored'> {
    const res = await this.ingestCapturedTextDetailed(rawText, source, occurredAtIso);
    return res.status;
  }

  async ingestCapturedTextDetailed(
    rawText: string,
    source: CaptureSource,
    occurredAtIso = new Date().toISOString(),
    options?: {
      draftId?: string;
      resolution?: 'pending' | 'approved' | 'dismissed';
      categoryId?: string | null;
      accountId?: string | null;
      note?: string;
      amountMinor?: number;
      type?: TransactionType;
      merchant?: string;
      allowBareReceiptAmount?: boolean;
      forceDuplicate?: boolean;
    }
  ): Promise<{
    status: 'saved' | 'draft' | 'duplicate' | 'ignored';
    draft?: CapturedDraft;
    transaction?: Transaction;
    duplicateTransaction?: Transaction;
    duplicateDraft?: CapturedDraft;
  }> {
    if (options?.resolution === 'dismissed') {
      if (options.draftId) {
        await this.dismissDraft(options.draftId);
      }
      const dismissCheck = parseTransactionText(rawText, {
        decimalPlaces: this._settings().decimalPlaces,
        occurredAtIso,
        allowBareReceiptAmount: options?.allowBareReceiptAmount
      });
      if (dismissCheck) {
        this.rememberDismissedHash(dismissCheck.dedupeHash);
      }
      return { status: 'ignored' };
    }

    if (options?.resolution === 'approved' && options.draftId) {
      const existingPending = this._capturedDrafts().find((d) => d.id === options.draftId);
      if (existingPending) {
        const tx = await this.approveDraft(existingPending.id, {
          categoryId: options.categoryId,
          accountId: options.accountId ?? undefined,
          type: options.type,
          note: options.note
        });
        return tx ? { status: 'saved', transaction: tx } : { status: 'ignored' };
      }
    }

    const parsedFromText = parseTransactionText(rawText, {
      decimalPlaces: this._settings().decimalPlaces,
      occurredAtIso,
      allowBareReceiptAmount: options?.allowBareReceiptAmount
    });
    const baseParsed =
      parsedFromText ??
      (options?.resolution === 'approved' && (options.amountMinor ?? 0) > 0
        ? {
          type: options.type ?? 'expense',
          amountMinor: Math.round(options.amountMinor!),
          merchant: options.merchant ?? '',
          accountHint: null,
          note: options.note?.trim() || options.merchant || rawText.slice(0, 80),
          confidence: 'high' as const,
          dedupeHash: computeDedupeHash(
            options.type ?? 'expense',
            Math.round(options.amountMinor!),
            options.merchant || rawText,
            occurredAtIso
          )
        }
        : null);
    if (!baseParsed) return { status: 'ignored' };

    const parsed = options?.type && options.type !== 'transfer'
      ? { ...baseParsed, type: options.type }
      : baseParsed;

    if (!options?.forceDuplicate) {
      if (source !== 'receipt' && this.hasRecentDismissedHash(parsed.dedupeHash)) {
        return { status: 'ignored' };
      }

      if (
        source === 'notification' &&
        options?.resolution !== 'approved' &&
        this.hasRecentCrossAppDuplicate(parsed.type, parsed.amountMinor, occurredAtIso, options?.draftId)
      ) {
        return { status: 'duplicate' };
      }

      const exactDup = findExactDuplicateMatch(parsed, this._transactions(), this._capturedDrafts(), {
        excludeDraftId: options?.draftId,
        skipLegacyHash: source === 'receipt' && !parsed.externalRef
      });
      if (exactDup) {
        if (options?.resolution === 'approved' && exactDup.draft) {
          const tx = await this.approveDraft(exactDup.draft.id, {
            categoryId: options.categoryId,
            accountId: options.accountId ?? undefined,
            type: options.type,
            note: options.note
          });
          return tx
            ? { status: 'saved', transaction: tx }
            : {
              status: 'duplicate',
              duplicateTransaction: exactDup.transaction,
              duplicateDraft: exactDup.draft
            };
        }
        return {
          status: 'duplicate',
          duplicateTransaction: exactDup.transaction,
          duplicateDraft: exactDup.draft
        };
      }
    }

    const haystack = `${parsed.merchant} ${options?.merchant ?? ''} ${rawText}`;
    const matchedRule = matchMerchantRule(haystack, this.activeMerchantRules());
    const cleanedMerchant =
      matchedRule?.cleanName ||
      cleanMerchantName(parsed.merchant) ||
      cleanMerchantName(parsed.note) ||
      parsed.merchant;

    const ruleAccount =
      matchedRule?.accountId
        ? this.activeAccounts().find((a) => a.id === matchedRule.accountId)
        : undefined;
    const isExplicitApproval = options?.resolution === 'approved';
    const account =
      (isExplicitApproval && options?.accountId
        ? this.activeAccounts().find((a) => a.id === options.accountId)
        : undefined) ??
      ruleAccount ??
      (options?.accountId ? this.activeAccounts().find((a) => a.id === options.accountId) : undefined) ??
      matchAccountForText(rawText, this.activeAccounts(), this._settings().defaultCaptureAccountId);

    const ruleCategory =
      matchedRule?.categoryId && parsed.type !== 'transfer'
        ? this.activeCategories().find(
            (c) => c.id === matchedRule.categoryId && c.type === parsed.type
          )
        : undefined;
    const matchedCategory =
      ruleCategory ??
      matchCategoryForText(
        `${cleanedMerchant} ${parsed.merchant} ${rawText}`,
        parsed.type,
        this.activeCategories()
      );
    const categoryId = isExplicitApproval
      ? (options?.categoryId ?? matchedCategory?.id ?? null)
      : (ruleCategory?.id ?? matchedCategory?.id ?? options?.categoryId ?? null);
    if (!account) return { status: 'ignored' };

    const fallbackCleanNote = parsed.note.replace(/\s*\(Auto-captured\)\s*/gi, '').trim();
    const defaultFormattedNote =
      matchedRule?.cleanName ||
      cleanedMerchant ||
      fallbackCleanNote ||
      parsed.note;
    const finalNote = options?.note?.trim() || defaultFormattedNote;

    // Auto-detect Credit Card bill payment text from a Bank account and target Credit Card
    const cardTarget = this.resolveCardBillTargetAccount(
      parsed.type,
      account.id,
      `${rawText} ${finalNote}`
    );
    const effectiveType: TransactionType = cardTarget ? 'transfer' : parsed.type;
    const effectiveToAccountId = cardTarget?.id ?? null;
    const effectiveCategoryId = effectiveType === 'transfer' ? null : categoryId;

    if (
      options?.resolution === 'approved' ||
      (options?.resolution !== 'pending' &&
        this._settings().autoPostCaptured &&
        parsed.confidence === 'high')
    ) {
      const pairedTx = !cardTarget
        ? await this.tryPairSelfTransfer(
            effectiveType,
            parsed.amountMinor,
            account.id,
            finalNote,
            occurredAtIso
          )
        : null;
      const transaction =
        pairedTx ??
        (await this.saveTransaction({
          type: effectiveType,
          amountMinor: parsed.amountMinor,
          accountId: account.id,
          toAccountId: effectiveToAccountId,
          categoryId: effectiveCategoryId,
          note: finalNote,
          occurredAt: occurredAtIso,
          ...(parsed.items && parsed.items.length > 0 ? { items: parsed.items } : {}),
          ...(parsed.externalRef ? { externalRef: parsed.externalRef } : {}),
          ...(parsed.captureFingerprint ? { captureFingerprint: parsed.captureFingerprint } : {})
        }));
      if (matchedRule && !pairedTx && effectiveType !== 'transfer') {
        await this.recordRuleMatchAndAutoSplit(transaction, matchedRule);
      }
      return { status: 'saved', transaction };
    }

    const draft: CapturedDraft = {
      id: options?.draftId || createUuid(),
      source,
      rawText,
      type: effectiveType,
      amountMinor: parsed.amountMinor,
      accountId: account.id,
      toAccountId: effectiveToAccountId,
      categoryId: effectiveCategoryId,
      merchant: cleanedMerchant || 'Auto-captured',
      note: finalNote,
      occurredAt: occurredAtIso,
      ...(parsed.items && parsed.items.length > 0 ? { items: parsed.items } : {}),
      ...(parsed.externalRef ? { externalRef: parsed.externalRef } : {}),
      ...(parsed.captureFingerprint ? { captureFingerprint: parsed.captureFingerprint } : {}),
      dedupeHash: parsed.dedupeHash,
      confidence: parsed.confidence,
      createdAt: new Date().toISOString()
    };

    await this.storage.putOne('captured_drafts', draft);
    this._capturedDrafts.update((list) => upsertItem(list, draft));
    return { status: 'draft', draft };
  }

  async approveDraft(
    draftId: string,
    overrides?:
      | string
      | null
      | {
          categoryId?: string | null;
          accountId?: string;
          type?: TransactionType;
          note?: string;
        }
  ): Promise<Transaction | null> {
    const draft = this._capturedDrafts().find((d) => d.id === draftId);
    if (!draft) return null;

    const patch =
      typeof overrides === 'object' && overrides !== null
        ? overrides
        : { categoryId: overrides };

    const defaultNote =
      draft.note.replace(/\s*\(Auto-captured\)\s*/gi, '').trim() ||
      cleanMerchantName(draft.merchant) ||
      draft.note;
    const cleanNote = patch.note?.trim() || defaultNote;
    const finalType = patch.type ?? draft.type;
    const finalAccountId = patch.accountId || draft.accountId;
    const finalCategoryId =
      patch.categoryId !== undefined && patch.categoryId !== null
        ? patch.categoryId
        : draft.categoryId;

    const cardTarget = this.resolveCardBillTargetAccount(
      finalType,
      finalAccountId,
      `${draft.rawText} ${cleanNote}`
    );
    const resolvedType: TransactionType = cardTarget ? 'transfer' : finalType;
    const resolvedToAccountId = draft.toAccountId ?? cardTarget?.id ?? null;

    const pairedTx =
      resolvedType !== 'transfer'
        ? await this.tryPairSelfTransfer(
            resolvedType,
            draft.amountMinor,
            finalAccountId,
            cleanNote,
            draft.occurredAt
          )
        : null;

    const tx =
      pairedTx ??
      (await this.saveTransaction({
        type: resolvedType,
        amountMinor: draft.amountMinor,
        accountId: finalAccountId,
        toAccountId: resolvedToAccountId,
        categoryId: resolvedType === 'transfer' ? null : finalCategoryId,
        note: cleanNote,
        occurredAt: draft.occurredAt,
        ...(draft.items && draft.items.length > 0 ? { items: draft.items } : {}),
        ...(draft.externalRef ? { externalRef: draft.externalRef } : {}),
        ...(draft.captureFingerprint ? { captureFingerprint: draft.captureFingerprint } : {})
      }));

    const userCorrectedInPopup =
      finalType !== 'transfer' &&
      (cleanNote !== defaultNote ||
        finalCategoryId !== draft.categoryId ||
        finalAccountId !== draft.accountId);

    let matchedRule = matchMerchantRule(
      `${draft.rawText} ${draft.merchant} ${cleanNote}`,
      this.activeMerchantRules()
    );
    if (userCorrectedInPopup) {
      const learned = await this.learnMerchantRuleFromCorrection({
        rawSource: draft.rawText || draft.merchant || defaultNote,
        cleanName: cleanNote,
        categoryId: finalCategoryId,
        accountId: finalAccountId
      });
      if (learned) {
        matchedRule = learned;
      }
    }
    if (matchedRule) {
      await this.recordRuleMatchAndAutoSplit(tx, matchedRule);
    }
    await this.dismissDraft(draftId, false);
    return tx;
  }

  async approveAllDrafts(): Promise<number> {
    const drafts = [...this._capturedDrafts()];
    for (const draft of drafts) {
      await this.approveDraft(draft.id);
    }
    return drafts.length;
  }

  async dismissDraft(draftId: string, rememberDismissed = true): Promise<void> {
    const draft = this._capturedDrafts().find((d) => d.id === draftId);
    if (rememberDismissed && draft) {
      if (draft.dedupeHash) {
        this.rememberDismissedHash(draft.dedupeHash);
      }
      this.rememberDismissedAmount(draft.type, draft.amountMinor, draft.occurredAt);
    }
    await this.storage.deleteOne('captured_drafts', draftId);
    this._capturedDrafts.update((list) => list.filter((d) => d.id !== draftId));
  }

  async applyNativeResolution(res: {
    id: string;
    resolution: 'approved' | 'dismissed' | 'pending';
    categoryId?: string;
    accountId?: string;
    type?: TransactionType;
    note?: string;
  }): Promise<boolean> {
    const draft = this._capturedDrafts().find((d) => d.id === res.id);
    if (!draft) return false;
    if (res.resolution === 'dismissed') {
      await this.dismissDraft(draft.id, true);
      return true;
    }
    if (res.resolution === 'pending') {
      const updatedDraft: CapturedDraft = {
        ...draft,
        ...(res.type ? { type: res.type } : {}),
        ...(res.accountId ? { accountId: res.accountId } : {}),
        ...(res.categoryId !== undefined ? { categoryId: res.categoryId || draft.categoryId } : {}),
        ...(res.note?.trim() ? { note: res.note.trim(), merchant: res.note.trim() } : {})
      };
      await this.storage.putOne('captured_drafts', updatedDraft);
      this._capturedDrafts.update((list) => upsertItem(list, updatedDraft));
      return true;
    }
    if (res.resolution === 'approved') {
      const tx = await this.approveDraft(draft.id, {
        categoryId: res.categoryId || undefined,
        accountId: res.accountId || undefined,
        type: res.type,
        note: res.note
      });
      return Boolean(tx);
    }
    return false;
  }

  async importBatchTransactions(
    entries: ReadonlyArray<{
      type: TransactionType;
      amountMinor: number;
      accountId: string;
      toAccountId: string | null;
      categoryId: string | null;
      note: string;
      occurredAt: string;
    }>
  ): Promise<{ imported: number; skippedDuplicates: number }> {
    const nowIso = new Date().toISOString();
    const existingHashes = new Set(
      this.activeTransactions().map((t) => computeDedupeHash(t.type, t.amountMinor, t.note, t.occurredAt))
    );

    const toSave: Transaction[] = [];
    let skippedDuplicates = 0;

    for (const item of entries) {
      const hash = computeDedupeHash(item.type, item.amountMinor, item.note, item.occurredAt);
      if (existingHashes.has(hash)) {
        skippedDuplicates += 1;
        continue;
      }
      existingHashes.add(hash);
      toSave.push({
        id: createUuid(),
        type: item.type,
        amountMinor: Math.max(0, Math.round(item.amountMinor)),
        accountId: item.accountId,
        toAccountId: item.type === 'transfer' ? item.toAccountId : null,
        categoryId: item.type === 'transfer' ? null : item.categoryId,
        note: item.note.trim(),
        occurredAt: item.occurredAt,
        updatedAt: nowIso,
        deletedAt: null
      });
    }

    if (toSave.length > 0) {
      await this.storage.putMany('transactions', toSave);
      this._transactions.update((list) => mergeMany(list, toSave));
    }
    return { imported: toSave.length, skippedDuplicates };
  }

  private hasRecentCrossAppDuplicate(
    type: TransactionType,
    amountMinor: number,
    occurredAtIso: string,
    currentDraftId?: string
  ): boolean {
    const targetMs = new Date(occurredAtIso).getTime();
    if (!Number.isFinite(targetMs) || amountMinor <= 0) return false;
    const windowMs = 2 * 60 * 1000;

    if (
      this._capturedDrafts().some(
        (d) =>
          d.id !== currentDraftId &&
          d.type === type &&
          d.amountMinor === amountMinor &&
          Math.abs(new Date(d.occurredAt).getTime() - targetMs) <= windowMs
      )
    ) {
      return true;
    }

    if (
      this.activeTransactions().some(
        (t) =>
          t.type === type &&
          t.amountMinor === amountMinor &&
          Math.abs(new Date(t.occurredAt).getTime() - targetMs) <= windowMs
      )
    ) {
      return true;
    }

    return this.hasRecentDismissedAmount(type, amountMinor, targetMs);
  }

  private rememberDismissedAmount(type: TransactionType, amountMinor: number, occurredAtIso: string): void {
    if (typeof localStorage === 'undefined' || amountMinor <= 0) return;
    try {
      const key = 'fynvo_dismissed_capture_amounts';
      const now = Date.now();
      const ttlMs = 2 * 60 * 1000;
      const parsed = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, number>;
      const pruned: Record<string, number> = {};
      for (const [k, ts] of Object.entries(parsed)) {
        if (typeof ts === 'number' && now - ts < ttlMs) pruned[k] = ts;
      }
      const occurredMs = new Date(occurredAtIso).getTime();
      pruned[`${type}|${amountMinor}`] = Number.isFinite(occurredMs) ? occurredMs : now;
      localStorage.setItem(key, JSON.stringify(pruned));
    } catch {
      // Ignore storage errors
    }
  }

  private hasRecentDismissedAmount(type: TransactionType, amountMinor: number, targetMs: number): boolean {
    if (typeof localStorage === 'undefined') return false;
    try {
      const parsed = JSON.parse(
        localStorage.getItem('fynvo_dismissed_capture_amounts') || '{}'
      ) as Record<string, number>;
      const ts = parsed[`${type}|${amountMinor}`];
      return typeof ts === 'number' && Math.abs(targetMs - ts) <= 2 * 60 * 1000;
    } catch {
      return false;
    }
  }

  private hasDuplicateHash(hash: string): boolean {
    if (this._capturedDrafts().some((d) => d.dedupeHash === hash)) {
      return true;
    }
    return this.activeTransactions().some(
      (t) =>
        computeDedupeHash(
          t.type,
          t.amountMinor,
          t.note.replace(/\s*\(Auto-captured\)\s*/gi, '').trim(),
          t.occurredAt
        ) === hash ||
        computeDedupeHash(t.type, t.amountMinor, t.note, t.occurredAt) === hash
    );
  }

  private rememberDismissedHash(hash: string): void {
    if (!hash || typeof localStorage === 'undefined') return;
    try {
      const key = 'fynvo_dismissed_capture_hashes';
      const now = Date.now();
      const ttlMs = 24 * 60 * 60 * 1000;
      const parsed = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, number>;
      const pruned: Record<string, number> = {};
      for (const [k, ts] of Object.entries(parsed)) {
        if (typeof ts === 'number' && now - ts < ttlMs) pruned[k] = ts;
      }
      pruned[hash] = now;
      localStorage.setItem(key, JSON.stringify(pruned));
    } catch {
      // Ignore storage quota errors
    }
  }

  private hasRecentDismissedHash(hash: string): boolean {
    if (!hash || typeof localStorage === 'undefined') return false;
    try {
      const parsed = JSON.parse(
        localStorage.getItem('fynvo_dismissed_capture_hashes') || '{}'
      ) as Record<string, number>;
      const ts = parsed[hash];
      return typeof ts === 'number' && Date.now() - ts < 24 * 60 * 60 * 1000;
    } catch {
      return false;
    }
  }

  private resolveCardBillTargetAccount(
    type: TransactionType,
    sourceAccountId: string,
    text: string
  ): Account | null {
    if (type !== 'expense' || !isCardBillPaymentText(text)) return null;
    const sourceAcc = this.activeAccounts().find((a) => a.id === sourceAccountId);
    if (sourceAcc && isCreditCardAccount(sourceAcc)) return null;

    const cards = this.activeAccounts().filter((a) => isCreditCardAccount(a) && a.id !== sourceAccountId);
    if (cards.length === 0) return null;
    const lower = text.toLowerCase();
    const namedCard = cards.find((c) => lower.includes(c.name.toLowerCase()));
    if (namedCard) return namedCard;
    return cards.length === 1 ? cards[0]! : null;
  }

  private async tryPairSelfTransfer(
    type: TransactionType,
    amountMinor: number,
    accountId: string,
    note: string,
    occurredAtIso: string
  ): Promise<Transaction | null> {
    if (type === 'transfer') return null;
    const counterpart = findSelfTransferCounterpart(
      { type, amountMinor, accountId, occurredAtIso },
      this.activeTransactions()
    );
    if (!counterpart) return null;

    const fromAccountId = type === 'expense' ? accountId : counterpart.accountId;
    const toAccountId = type === 'expense' ? counterpart.accountId : accountId;
    const toAcc = this.activeAccounts().find((a) => a.id === toAccountId);
    const mergedNote =
      toAcc && isCreditCardAccount(toAcc)
        ? `${toAcc.name} Bill Payment`
        : note || counterpart.note || 'Self Transfer';

    return this.saveTransaction({
      id: counterpart.id,
      type: 'transfer',
      amountMinor: counterpart.amountMinor,
      accountId: fromAccountId,
      toAccountId,
      categoryId: null,
      note: mergedNote,
      occurredAt: counterpart.occurredAt
    });
  }

  async saveAccount(input: {
    id?: string;
    name: string;
    icon: string;
    color: string;
    initialBalanceMinor: number;
    includeInTotal: boolean;
    accountKind?: AccountKind;
    creditLimitMinor?: number | null;
    statementDay?: number | null;
    dueDay?: number | null;
  }): Promise<Account> {
    const nowIso = new Date().toISOString();
    const existing = input.id ? this._accounts().find((a) => a.id === input.id) : undefined;
    const accountKind = input.accountKind ?? existing?.accountKind ?? 'bank';
    const isCard = accountKind === 'credit_card';
    const record: Account = {
      id: input.id ?? createUuid(),
      name: input.name.trim(),
      icon: input.icon,
      color: input.color,
      initialBalanceMinor: Math.round(input.initialBalanceMinor),
      includeInTotal: input.includeInTotal,
      sortOrder: existing?.sortOrder ?? this.activeAccounts().length + 1,
      accountKind,
      creditLimitMinor: isCard ? Math.max(0, Math.round(input.creditLimitMinor ?? 0)) : null,
      statementDay: isCard ? (input.statementDay ?? 15) : null,
      dueDay: isCard ? (input.dueDay ?? 5) : null,
      updatedAt: nowIso,
      deletedAt: null
    };
    await this.storage.putOne('accounts', record);
    this._accounts.update((list) => upsertItem(list, record));
    return record;
  }

  async deleteAccount(id: string): Promise<void> {
    const existing = this._accounts().find((a) => a.id === id);
    if (!existing) return;
    const nowIso = new Date().toISOString();
    const tombstoned: Account = { ...existing, deletedAt: nowIso, updatedAt: nowIso };
    await this.storage.putOne('accounts', tombstoned);
    this._accounts.update((list) => upsertItem(list, tombstoned));
  }

  async saveCategory(input: {
    id?: string;
    name: string;
    type: CategoryType;
    icon: string;
    color: string;
  }): Promise<Category> {
    const nowIso = new Date().toISOString();
    const existing = input.id ? this._categories().find((c) => c.id === input.id) : undefined;
    const record: Category = {
      id: input.id ?? createUuid(),
      name: input.name.trim(),
      type: input.type,
      icon: input.icon,
      color: input.color,
      sortOrder: existing?.sortOrder ?? this.activeCategories().length + 1,
      updatedAt: nowIso,
      deletedAt: null
    };
    await this.storage.putOne('categories', record);
    this._categories.update((list) => upsertItem(list, record));
    return record;
  }

  async deleteCategory(id: string, reassignCategoryId?: string): Promise<void> {
    const existing = this._categories().find((c) => c.id === id);
    if (!existing) return;
    const nowIso = new Date().toISOString();

    if (reassignCategoryId) {
      const affected = this._transactions()
        .filter((t) => !t.deletedAt && t.categoryId === id)
        .map((t) => ({ ...t, categoryId: reassignCategoryId, updatedAt: nowIso }));
      if (affected.length > 0) {
        await this.storage.putMany('transactions', affected);
        this._transactions.update((list) => mergeMany(list, affected));
      }
    }

    const tombstoned: Category = { ...existing, deletedAt: nowIso, updatedAt: nowIso };
    await this.storage.putOne('categories', tombstoned);
    this._categories.update((list) => upsertItem(list, tombstoned));
  }

  async setBudget(categoryId: string, monthKey: string, limitMinor: number): Promise<void> {
    const nowIso = new Date().toISOString();
    const existing = this._budgets().find((b) => b.categoryId === categoryId && b.monthKey === monthKey && !b.deletedAt);
    const record: Budget = {
      id: existing?.id ?? createUuid(),
      categoryId,
      monthKey,
      limitMinor: Math.max(0, Math.round(limitMinor)),
      updatedAt: nowIso,
      deletedAt: limitMinor <= 0 ? nowIso : null
    };
    await this.storage.putOne('budgets', record);
    this._budgets.update((list) => upsertItem(list, record));
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<void> {
    const next: AppSettings = { ...this._settings(), ...patch };
    await this.storage.saveSettings(next);
    this._settings.set(next);
    this.theme.applyMode(next.themeMode, next.accentColor, next.fontFamily, next.fontScale);
  }

  createBackupPayload(): BackupPayload {
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      settings: this._settings(),
      accounts: this._accounts(),
      categories: this._categories(),
      transactions: this._transactions(),
      budgets: this._budgets(),
      recurringRules: this._recurringRules(),
      splitMembers: this._splitMembers(),
      splitGroups: this._splitGroups(),
      splitExpenses: this._splitExpenses(),
      merchantRules: this._merchantRules(),
      goalPots: this._goalPots()
    };
  }

  async restoreBackupPayload(payload: BackupPayload): Promise<void> {
    const normalized = normalizeBackupPayloadForRestore(payload, createDefaultSettings());

    await this.storage.replaceAllData({
      accounts: normalized.accounts,
      categories: normalized.categories,
      transactions: normalized.transactions,
      budgets: normalized.budgets,
      recurringRules: normalized.recurringRules,
      capturedDrafts: [],
      splitMembers: normalized.splitMembers,
      splitGroups: normalized.splitGroups,
      splitExpenses: normalized.splitExpenses,
      merchantRules: normalized.merchantRules,
      goalPots: normalized.goalPots,
      settings: normalized.settings
    });
    this._accounts.set(normalized.accounts);
    this._categories.set(normalized.categories);
    this._transactions.set(normalized.transactions);
    this._budgets.set(normalized.budgets);
    this._recurringRules.set(normalized.recurringRules);
    this._capturedDrafts.set([]);
    this._splitMembers.set(normalized.splitMembers);
    this._splitGroups.set(normalized.splitGroups);
    this._splitExpenses.set(normalized.splitExpenses);
    this._merchantRules.set(normalized.merchantRules);
    this._goalPots.set(normalized.goalPots);
    this._settings.set(normalized.settings);
    this.theme.applyMode(
      normalized.settings.themeMode,
      normalized.settings.accentColor,
      normalized.settings.fontFamily,
      normalized.settings.fontScale
    );
  }

  async saveMerchantRule(input: {
    id?: string;
    matchPattern: string;
    cleanName: string;
    categoryId: string | null;
    accountId: string | null;
    autoSplitGroupId?: string | null;
    autoSplitMemberIds?: string[];
    isActive?: boolean;
    hitCount?: number;
  }): Promise<MerchantRule> {
    const existing = input.id ? this._merchantRules().find((r) => r.id === input.id) : undefined;
    const record: MerchantRule = {
      id: input.id ?? createUuid(),
      matchPattern: input.matchPattern.trim().toLowerCase(),
      cleanName: input.cleanName.trim(),
      categoryId: input.categoryId,
      accountId: input.accountId,
      autoSplitGroupId: input.autoSplitGroupId ?? null,
      autoSplitMemberIds:
        input.autoSplitMemberIds && input.autoSplitMemberIds.length > 0
          ? Array.from(new Set(input.autoSplitMemberIds))
          : undefined,
      hitCount: input.hitCount ?? existing?.hitCount ?? 0,
      isActive: input.isActive ?? existing?.isActive ?? true,
      updatedAt: new Date().toISOString(),
      deletedAt: null
    };
    await this.storage.putOne('merchant_rules', record);
    this._merchantRules.update((list) => upsertItem(list, record));
    return record;
  }

  async deleteMerchantRule(id: string): Promise<void> {
    const existing = this._merchantRules().find((r) => r.id === id);
    if (!existing || existing.deletedAt) return;
    const deleted: MerchantRule = {
      ...existing,
      deletedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await this.storage.putOne('merchant_rules', deleted);
    this._merchantRules.update((list) => upsertItem(list, deleted));
  }

  async learnMerchantRuleFromCorrection(input: {
    rawSource: string;
    cleanName: string;
    categoryId: string | null;
    accountId: string | null;
  }): Promise<MerchantRule | null> {
    const pattern = extractLearnPattern(input.rawSource);
    const cleanPayee = input.cleanName.replace(/\s*\(Auto-captured\)\s*/gi, '').trim();
    if (!pattern || pattern.length < 3 || !cleanPayee) {
      return null;
    }

    const existing = this.activeMerchantRules().find(
      (r) => r.matchPattern.toLowerCase() === pattern
    );

    return this.saveMerchantRule({
      id: existing?.id,
      matchPattern: pattern,
      cleanName: cleanPayee,
      categoryId: input.categoryId ?? existing?.categoryId ?? null,
      accountId: input.accountId ?? existing?.accountId ?? null,
      autoSplitGroupId: existing?.autoSplitGroupId ?? null,
      autoSplitMemberIds: existing?.autoSplitMemberIds,
      isActive: true,
      hitCount: (existing?.hitCount ?? 0) + 1
    });
  }

  async recordRuleMatchAndAutoSplit(
    tx: Transaction,
    rule: MerchantRule
  ): Promise<SplitExpense | null> {
    await this.saveMerchantRule({
      id: rule.id,
      matchPattern: rule.matchPattern,
      cleanName: rule.cleanName,
      categoryId: rule.categoryId,
      accountId: rule.accountId,
      autoSplitGroupId: rule.autoSplitGroupId,
      autoSplitMemberIds: rule.autoSplitMemberIds,
      isActive: rule.isActive,
      hitCount: rule.hitCount + 1
    });

    if (tx.type !== 'expense' || tx.amountMinor <= 0) return null;
    if (this.activeSplitExpenses().some((e) => e.linkedTransactionId === tx.id)) {
      return null;
    }

    const selfId = this.selfSplitMemberId();
    const targetGroup = rule.autoSplitGroupId
      ? this.activeSplitGroups().find((g) => g.id === rule.autoSplitGroupId)
      : undefined;

    const participantIds = targetGroup
      ? Array.from(new Set([selfId, ...targetGroup.memberIds]))
      : rule.autoSplitMemberIds && rule.autoSplitMemberIds.length > 0
        ? Array.from(new Set([selfId, ...rule.autoSplitMemberIds]))
        : [];

    if (participantIds.length < 2) return null;

    return this.saveSplitExpense({
      groupId: targetGroup?.id ?? null,
      title: rule.cleanName || tx.note || 'Auto Split',
      totalMinor: tx.amountMinor,
      splitMode: 'equal',
      payers: [{ memberId: selfId, paidMinor: tx.amountMinor }],
      shares: allocateEqualMinor(tx.amountMinor, participantIds),
      occurredAt: tx.occurredAt,
      note: `Auto-split via rule "${rule.matchPattern}"`,
      linkedTransactionId: tx.id
    });
  }

  async saveGoalPot(input: {
    id?: string;
    name: string;
    icon: string;
    color: string;
    targetMinor: number;
    savedMinor?: number;
    monthlyAutoSaveMinor?: number;
    targetDate?: string | null;
    linkedAccountId?: string | null;
    isArchived?: boolean;
  }): Promise<GoalPot> {
    const existing = input.id ? this._goalPots().find((g) => g.id === input.id) : undefined;
    const nowIso = new Date().toISOString();
    const record: GoalPot = {
      id: input.id ?? createUuid(),
      name: input.name.trim(),
      icon: input.icon || existing?.icon || 'shield-checkmark-outline',
      color: input.color || existing?.color || '#1b6b46',
      targetMinor: Math.max(100, Math.round(input.targetMinor)),
      savedMinor: Math.max(0, Math.round(input.savedMinor ?? existing?.savedMinor ?? 0)),
      monthlyAutoSaveMinor: Math.max(0, Math.round(input.monthlyAutoSaveMinor ?? existing?.monthlyAutoSaveMinor ?? 0)),
      targetDate: input.targetDate ?? existing?.targetDate ?? null,
      linkedAccountId: input.linkedAccountId !== undefined ? input.linkedAccountId : existing?.linkedAccountId ?? null,
      isArchived: input.isArchived ?? existing?.isArchived ?? false,
      contributions: existing?.contributions ?? [],
      updatedAt: nowIso,
      deletedAt: null
    };
    await this.storage.putOne('goal_pots', record);
    this._goalPots.update((list) => upsertItem(list, record));
    return record;
  }

  async contributeToGoalPot(input: {
    potId: string;
    amountMinor: number; // positive = add to pot, negative = withdraw
    note?: string;
    accountId?: string | null;
    recordTransferToAccountId?: string | null;
  }): Promise<GoalPot | null> {
    const existing = this._goalPots().find((g) => g.id === input.potId && !g.deletedAt);
    if (!existing) return null;

    const deltaMinor = Math.round(input.amountMinor);
    if (deltaMinor === 0) return existing;

    const nowIso = new Date().toISOString();
    const nextSaved = Math.max(0, existing.savedMinor + deltaMinor);
    const actualDelta = nextSaved - existing.savedMinor;
    if (actualDelta === 0) return existing;

    let linkedTransactionId: string | null = null;
    if (input.accountId && input.recordTransferToAccountId && input.accountId !== input.recordTransferToAccountId) {
      const fromAcc = actualDelta > 0 ? input.accountId : input.recordTransferToAccountId;
      const toAcc = actualDelta > 0 ? input.recordTransferToAccountId : input.accountId;
      const ledgerTx = await this.saveTransaction({
        type: 'transfer',
        amountMinor: Math.abs(actualDelta),
        accountId: fromAcc,
        toAccountId: toAcc,
        categoryId: null,
        note: input.note?.trim() || `${existing.name} Goal ${actualDelta > 0 ? 'deposit' : 'withdrawal'}`,
        occurredAt: nowIso
      });
      linkedTransactionId = ledgerTx.id;
    }

    const entry: GoalPotContribution = {
      id: createUuid(),
      amountMinor: actualDelta,
      note: input.note?.trim() || (actualDelta > 0 ? 'Added to goal' : 'Withdrawn from goal'),
      accountId: input.accountId ?? existing.linkedAccountId ?? null,
      occurredAt: nowIso,
      linkedTransactionId
    };

    const updated: GoalPot = {
      ...existing,
      savedMinor: nextSaved,
      contributions: [entry, ...existing.contributions].slice(0, 50),
      updatedAt: nowIso
    };
    await this.storage.putOne('goal_pots', updated);
    this._goalPots.update((list) => upsertItem(list, updated));
    return updated;
  }

  async deleteGoalPot(id: string): Promise<void> {
    const existing = this._goalPots().find((g) => g.id === id);
    if (!existing || existing.deletedAt) return;
    const nowIso = new Date().toISOString();
    const deleted: GoalPot = {
      ...existing,
      deletedAt: nowIso,
      updatedAt: nowIso
    };
    await this.storage.putOne('goal_pots', deleted);
    this._goalPots.update((list) => upsertItem(list, deleted));
  }

  getLinkedSplitExpense(transactionId: string): SplitExpense | null {
    return this.splitExpenseByLinkedTxId().get(transactionId) ?? null;
  }

  getSplitBadgeLabel(exp: SplitExpense): string {
    if (exp.isSettlement) return 'Split Settlement';
    if (exp.groupId) {
      const grp = this.activeSplitGroups().find((g) => g.id === exp.groupId);
      if (grp) return `Split • ${grp.name}`;
    }
    return 'Splitwise';
  }

  getGroupExpenses(groupId: string): SplitExpense[] {
    return this.activeSplitExpenses().filter((e) => e.groupId === groupId);
  }

  getGroupSelfNetMinor(groupId: string): number {
    const balances = computePairwiseBalancesForSelf(this.getGroupExpenses(groupId), this.selfSplitMemberId());
    return balances.reduce((sum, pair) => sum + pair.netMinor, 0);
  }

  getGroupDebts(groupId: string): DebtTransfer[] {
    const group = this.activeSplitGroups().find((g) => g.id === groupId);
    const expenses = this.getGroupExpenses(groupId);
    if (group?.simplifyDebts !== false) {
      return computeSimplifiedDebts(expenses);
    }

    // Without group-wide simplification, preserve direct debtor -> creditor pairs per expense
    // while netting opposite edges between the exact same two members.
    const pairNets = new Map<string, number>();
    for (const exp of expenses) {
      for (const debt of computeSimplifiedDebts([exp])) {
        const [a, b] =
          debt.fromMemberId < debt.toMemberId
            ? [debt.fromMemberId, debt.toMemberId]
            : [debt.toMemberId, debt.fromMemberId];
        const key = `${a}::${b}`;
        const sign = debt.fromMemberId === a ? 1 : -1;
        pairNets.set(key, (pairNets.get(key) ?? 0) + sign * debt.amountMinor);
      }
    }

    const result: DebtTransfer[] = [];
    for (const [key, net] of pairNets.entries()) {
      if (net === 0) continue;
      const [a, b] = key.split('::');
      result.push({
        fromMemberId: net > 0 ? a! : b!,
        toMemberId: net > 0 ? b! : a!,
        amountMinor: Math.abs(net)
      });
    }
    return result.sort((a, b) => b.amountMinor - a.amountMinor);
  }

  async saveSplitMember(input: {
    id?: string;
    name: string;
    phoneOrUpi?: string;
  }): Promise<SplitMember> {
    const existing = input.id ? this._splitMembers().find((m) => m.id === input.id) : undefined;
    const record: SplitMember = {
      id: input.id ?? createUuid(),
      name: input.name.trim(),
      phoneOrUpi: input.phoneOrUpi?.trim() || undefined,
      isSelf: existing?.isSelf,
      sortOrder: existing?.sortOrder ?? this._splitMembers().length,
      updatedAt: new Date().toISOString(),
      deletedAt: null
    };
    await this.storage.putOne('split_members', record);
    this._splitMembers.update((list) => upsertItem(list, record));
    return record;
  }

  async deleteSplitMember(id: string): Promise<void> {
    const existing = this._splitMembers().find((m) => m.id === id);
    if (!existing || existing.deletedAt || existing.isSelf) return;
    const deleted: SplitMember = {
      ...existing,
      deletedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await this.storage.putOne('split_members', deleted);
    this._splitMembers.update((list) => upsertItem(list, deleted));
  }

  async saveSplitGroup(input: {
    id?: string;
    name: string;
    icon?: string;
    color?: string;
    memberIds: string[];
    simplifyDebts?: boolean;
  }): Promise<SplitGroup> {
    const existing = input.id ? this._splitGroups().find((g) => g.id === input.id) : undefined;
    const selfId = this.selfSplitMemberId();
    const dedupMembers = Array.from(new Set([selfId, ...input.memberIds]));
    const record: SplitGroup = {
      id: input.id ?? createUuid(),
      name: input.name.trim(),
      icon: input.icon ?? existing?.icon ?? 'people-outline',
      color: input.color ?? existing?.color ?? '#3b82f6',
      memberIds: dedupMembers,
      simplifyDebts: input.simplifyDebts ?? existing?.simplifyDebts ?? true,
      updatedAt: new Date().toISOString(),
      deletedAt: null
    };
    await this.storage.putOne('split_groups', record);
    this._splitGroups.update((list) => upsertItem(list, record));
    return record;
  }

  async deleteSplitGroup(id: string, clearExpenses = true): Promise<void> {
    const existing = this._splitGroups().find((g) => g.id === id);
    if (!existing || existing.deletedAt) return;
    const nowIso = new Date().toISOString();
    const deleted: SplitGroup = {
      ...existing,
      deletedAt: nowIso,
      updatedAt: nowIso
    };
    await this.storage.putOne('split_groups', deleted);
    this._splitGroups.update((list) => upsertItem(list, deleted));

    if (clearExpenses) {
      const groupExpIds = this.activeSplitExpenses()
        .filter((e) => e.groupId === id)
        .map((e) => e.id);
      if (groupExpIds.length > 0) {
        await this.clearSplitExpensesByIds(groupExpIds);
      }
    }
  }

  async saveSplitExpense(input: {
    id?: string;
    groupId: string | null;
    title: string;
    totalMinor: number;
    splitMode: SplitMode;
    payers: SplitPayer[];
    shares: SplitShare[];
    itemAssignments?: SplitItemAssignment[];
    isSettlement?: boolean;
    occurredAt: string;
    note?: string;
    linkedTransactionId?: string | null;
  }): Promise<SplitExpense> {
    const record: SplitExpense = {
      id: input.id ?? createUuid(),
      groupId: input.groupId,
      title: input.title.trim(),
      totalMinor: Math.max(0, Math.round(input.totalMinor)),
      splitMode: input.splitMode,
      payers: input.payers.map((p) => ({
        memberId: p.memberId,
        paidMinor: Math.max(0, Math.round(p.paidMinor))
      })),
      shares: input.shares.map((s) => ({
        memberId: s.memberId,
        owedMinor: Math.max(0, Math.round(s.owedMinor)),
        ...(s.weightOrPercent !== undefined ? { weightOrPercent: s.weightOrPercent } : {})
      })),
      ...(input.itemAssignments && input.itemAssignments.length > 0
        ? { itemAssignments: input.itemAssignments }
        : {}),
      ...(input.isSettlement ? { isSettlement: true } : {}),
      occurredAt: input.occurredAt,
      note: (input.note ?? '').trim(),
      linkedTransactionId: input.linkedTransactionId ?? null,
      updatedAt: new Date().toISOString(),
      deletedAt: null
    };
    await this.storage.putOne('split_expenses', record);
    this._splitExpenses.update((list) => upsertItem(list, record));
    return record;
  }

  async deleteSplitExpense(
    id: string,
    options?: { alsoDeleteLinkedTransaction?: boolean }
  ): Promise<void> {
    await this.clearSplitExpensesByIds([id], {
      alsoDeleteLinkedTransactions: options?.alsoDeleteLinkedTransaction
    });
  }

  async clearSplitExpensesByIds(
    ids: readonly string[],
    options?: { alsoDeleteLinkedTransactions?: boolean }
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const idSet = new Set(ids);
    const nowIso = new Date().toISOString();
    const targets = this._splitExpenses().filter((e) => !e.deletedAt && idSet.has(e.id));
    if (targets.length === 0) return 0;

    const tombstoned: SplitExpense[] = targets.map((e) => ({
      ...e,
      deletedAt: nowIso,
      updatedAt: nowIso
    }));
    await this.storage.putMany('split_expenses', tombstoned);
    this._splitExpenses.update((list) => mergeMany(list, tombstoned));

    if (options?.alsoDeleteLinkedTransactions) {
      const linkedTxIds = targets
        .map((e) => e.linkedTransactionId)
        .filter((txId): txId is string => Boolean(txId));
      if (linkedTxIds.length > 0) {
        await this.deleteTransactions(linkedTxIds);
      }
    }
    return tombstoned.length;
  }

  async clearGroupSplitExpenses(
    groupId: string,
    options?: { alsoDeleteLinkedTransactions?: boolean }
  ): Promise<number> {
    const ids = this.activeSplitExpenses()
      .filter((e) => e.groupId === groupId)
      .map((e) => e.id);
    return this.clearSplitExpensesByIds(ids, options);
  }

  async clearFriendSplitExpenses(
    friendId: string,
    options?: { alsoDeleteLinkedTransactions?: boolean }
  ): Promise<number> {
    const ids = this.activeSplitExpenses()
      .filter(
        (e) =>
          e.payers.some((p) => p.memberId === friendId) ||
          e.shares.some((s) => s.memberId === friendId)
      )
      .map((e) => e.id);
    return this.clearSplitExpensesByIds(ids, options);
  }

  async clearSettledSplitActivity(options?: {
    alsoDeleteLinkedTransactions?: boolean;
  }): Promise<number> {
    const idsToClear = new Set<string>();
    const activeExpenses = this.activeSplitExpenses();

    // 1. Groups with zero remaining debts across all members
    for (const grp of this.activeSplitGroups()) {
      const groupExps = activeExpenses.filter((e) => e.groupId === grp.id);
      if (groupExps.length > 0 && computeSimplifiedDebts(groupExps).length === 0) {
        for (const e of groupExps) idsToClear.add(e.id);
      }
    }

    // 2. Friends whose overall net balance with Self is 0 (for 1-on-1 / non-group settled entries)
    const balances = this.splitBalancesByMember();
    const settledFriendIds = new Set(
      this.otherSplitMembers()
        .filter((m) => (balances.get(m.id) ?? 0) === 0)
        .map((m) => m.id)
    );
    const selfId = this.selfSplitMemberId();
    for (const exp of activeExpenses) {
      if (exp.groupId) continue;
      const participants = new Set([
        ...exp.payers.map((p) => p.memberId),
        ...exp.shares.map((s) => s.memberId)
      ]);
      participants.delete(selfId);
      if (participants.size > 0 && Array.from(participants).every((id) => settledFriendIds.has(id))) {
        idsToClear.add(exp.id);
      }
    }

    return this.clearSplitExpensesByIds(Array.from(idsToClear), options);
  }

  async clearAllSplitExpenses(options?: {
    alsoDeleteLinkedTransactions?: boolean;
  }): Promise<number> {
    const ids = this.activeSplitExpenses().map((e) => e.id);
    return this.clearSplitExpensesByIds(ids, options);
  }

  async clearAllSplitwiseData(options?: {
    alsoDeleteLinkedTransactions?: boolean;
  }): Promise<void> {
    await this.clearAllSplitExpenses(options);
    const nowIso = new Date().toISOString();

    const groups = this._splitGroups()
      .filter((g) => !g.deletedAt)
      .map((g) => ({ ...g, deletedAt: nowIso, updatedAt: nowIso }));
    if (groups.length > 0) {
      await this.storage.putMany('split_groups', groups);
      this._splitGroups.update((list) => mergeMany(list, groups));
    }

    const friends = this._splitMembers()
      .filter((m) => !m.deletedAt && !m.isSelf)
      .map((m) => ({ ...m, deletedAt: nowIso, updatedAt: nowIso }));
    if (friends.length > 0) {
      await this.storage.putMany('split_members', friends);
      this._splitMembers.update((list) => mergeMany(list, friends));
    }
  }

  async settleUpMember(input: {
    otherMemberId: string;
    amountMinor: number;
    direction: 'you_paid' | 'they_paid';
    groupId?: string | null;
    accountId?: string | null;
    recordInLedger?: boolean;
    note?: string;
  }): Promise<SplitExpense> {
    const selfId = this.selfSplitMemberId();
    const otherMember = this.activeSplitMembers().find((m) => m.id === input.otherMemberId);
    const amountMinor = Math.max(0, Math.round(input.amountMinor));
    const occurredAt = new Date().toISOString();
    const payerId = input.direction === 'you_paid' ? selfId : input.otherMemberId;
    const receiverId = input.direction === 'you_paid' ? input.otherMemberId : selfId;

    let linkedTransactionId: string | null = null;
    if (input.recordInLedger && input.accountId && amountMinor > 0) {
      const fallbackCat =
        input.direction === 'you_paid'
          ? this.expenseCategories()[0]?.id ?? null
          : this.incomeCategories()[0]?.id ?? null;
      const ledgerTx = await this.saveTransaction({
        type: input.direction === 'you_paid' ? 'expense' : 'income',
        amountMinor,
        accountId: input.accountId,
        toAccountId: null,
        categoryId: fallbackCat,
        note:
          input.note?.trim() ||
          (input.direction === 'you_paid'
            ? `Settled up with ${otherMember?.name ?? 'Friend'}`
            : `Settlement received from ${otherMember?.name ?? 'Friend'}`),
        occurredAt
      });
      linkedTransactionId = ledgerTx.id;
    }

    const title =
      input.direction === 'you_paid'
        ? `You paid ${otherMember?.name ?? 'Friend'}`
        : `${otherMember?.name ?? 'Friend'} paid you`;

    return this.saveSplitExpense({
      groupId: input.groupId ?? null,
      title,
      totalMinor: amountMinor,
      splitMode: 'exact',
      payers: [{ memberId: payerId, paidMinor: amountMinor }],
      shares: [{ memberId: receiverId, owedMinor: amountMinor }],
      isSettlement: true,
      occurredAt,
      note: input.note ?? 'Settlement',
      linkedTransactionId
    });
  }

  async applyServerChanges(changes: SyncChangeSet, serverTime: string): Promise<void> {
    const mergedAccounts = mergeByTimestamp(this._accounts(), changes.accounts);
    const mergedCategories = mergeByTimestamp(this._categories(), changes.categories);
    const mergedTransactions = mergeByTimestamp(this._transactions(), changes.transactions);
    const mergedBudgets = mergeByTimestamp(this._budgets(), changes.budgets);

    await Promise.all([
      this.storage.putMany('accounts', changes.accounts),
      this.storage.putMany('categories', changes.categories),
      this.storage.putMany('transactions', changes.transactions),
      this.storage.putMany('budgets', changes.budgets)
    ]);

    this._accounts.set(mergedAccounts);
    this._categories.set(mergedCategories);
    this._transactions.set(mergedTransactions);
    this._budgets.set(mergedBudgets);
    await this.updateSettings({ lastSyncAt: serverTime });
  }

  collectChangesSince(sinceIso: string | null): SyncChangeSet {
    const cutoff = sinceIso ? new Date(sinceIso).getTime() : 0;
    const isModified = (updatedAt: string) => new Date(updatedAt).getTime() > cutoff;
    return {
      accounts: this._accounts().filter((x) => isModified(x.updatedAt)),
      categories: this._categories().filter((x) => isModified(x.updatedAt)),
      transactions: this._transactions().filter((x) => isModified(x.updatedAt)),
      budgets: this._budgets().filter((x) => isModified(x.updatedAt))
    };
  }
}

function upsertItem<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return [...list, item];
  const copy = [...list];
  copy[idx] = item;
  return copy;
}

function mergeMany<T extends { id: string }>(list: T[], updates: T[]): T[] {
  const map = new Map(list.map((x) => [x.id, x]));
  for (const item of updates) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

function mergeByTimestamp<T extends { id: string; updatedAt: string }>(local: T[], incoming: T[]): T[] {
  const map = new Map(local.map((x) => [x.id, x]));
  for (const item of incoming) {
    const current = map.get(item.id);
    if (!current || new Date(item.updatedAt).getTime() >= new Date(current.updatedAt).getTime()) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}
