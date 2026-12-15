import { Account, Transaction } from '../models/entities.js';

export type UtilizationLevel = 'healthy' | 'elevated' | 'high' | 'critical';

export interface CreditCardCycleBounds {
  statementDay: number;
  dueDay: number;
  currentCycleStart: Date;
  currentCycleEnd: Date;
  lastStatementStart: Date;
  lastStatementClose: Date;
  nextDueDate: Date;
  cycleLabel: string;
  dueDateLabel: string;
}

export interface CreditCardSummary {
  accountId: string;
  creditLimitMinor: number;
  outstandingMinor: number;
  availableCreditMinor: number;
  billedDueMinor: number;
  unbilledSpendMinor: number;
  lastStatementTotalMinor: number;
  paymentsSinceCloseMinor: number;
  utilizationPercent: number;
  utilizationLevel: UtilizationLevel;
  overThirtyPercent: boolean;
  daysUntilDue: number;
  isDueSoon: boolean;
  isOverdue: boolean;
  cycle: CreditCardCycleBounds;
}

export function isCreditCardAccount(account: Account): boolean {
  return account.accountKind === 'credit_card' || (account.creditLimitMinor ?? 0) > 0;
}

function clampDay(day: number | null | undefined, fallback: number): number {
  if (typeof day !== 'number' || !Number.isFinite(day)) return fallback;
  return Math.min(28, Math.max(1, Math.round(day)));
}

function formatShortDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function getCreditCardCycleBounds(
  rawStatementDay: number | null | undefined,
  rawDueDay: number | null | undefined,
  now = new Date()
): CreditCardCycleBounds {
  const statementDay = clampDay(rawStatementDay, 15);
  const dueDay = clampDay(rawDueDay, 5);

  const todayDate = now.getDate();
  const y = now.getFullYear();
  const m = now.getMonth();

  // Current open cycle closes on statementDay of this month (if today <= statementDay) else next month
  const currentCycleEnd =
    todayDate <= statementDay
      ? new Date(y, m, statementDay, 23, 59, 59, 999)
      : new Date(y, m + 1, statementDay, 23, 59, 59, 999);

  const lastStatementClose = new Date(
    currentCycleEnd.getFullYear(),
    currentCycleEnd.getMonth() - 1,
    statementDay,
    23,
    59,
    59,
    999
  );
  const currentCycleStart = new Date(
    lastStatementClose.getFullYear(),
    lastStatementClose.getMonth(),
    statementDay + 1,
    0,
    0,
    0,
    0
  );
  const prevStatementClose = new Date(
    lastStatementClose.getFullYear(),
    lastStatementClose.getMonth() - 1,
    statementDay,
    23,
    59,
    59,
    999
  );
  const lastStatementStart = new Date(
    prevStatementClose.getFullYear(),
    prevStatementClose.getMonth(),
    statementDay + 1,
    0,
    0,
    0,
    0
  );

  // Due date for lastStatementClose falls in the same month if dueDay > statementDay, else next month
  const dueMonthOffset = dueDay > statementDay ? 0 : 1;
  const nextDueDate = new Date(
    lastStatementClose.getFullYear(),
    lastStatementClose.getMonth() + dueMonthOffset,
    dueDay,
    23,
    59,
    59,
    999
  );

  return {
    statementDay,
    dueDay,
    currentCycleStart,
    currentCycleEnd,
    lastStatementStart,
    lastStatementClose,
    nextDueDate,
    cycleLabel: `${formatShortDate(currentCycleStart)} – ${formatShortDate(currentCycleEnd)}`,
    dueDateLabel: formatShortDate(nextDueDate)
  };
}

export function computeCreditCardSummary(
  account: Account,
  balanceMinor: number,
  transactions: readonly Transaction[],
  now = new Date()
): CreditCardSummary {
  const cycle = getCreditCardCycleBounds(account.statementDay, account.dueDay, now);
  const creditLimitMinor = Math.max(0, Math.round(account.creditLimitMinor ?? 0));
  const outstandingMinor = Math.max(0, -Math.round(balanceMinor));
  const availableCreditMinor = creditLimitMinor > 0 ? Math.max(0, creditLimitMinor - outstandingMinor) : 0;

  const openStartMs = cycle.currentCycleStart.getTime();
  const openEndMs = cycle.currentCycleEnd.getTime();
  const prevStartMs = cycle.lastStatementStart.getTime();
  const prevEndMs = cycle.lastStatementClose.getTime();

  let unbilledSpendMinor = 0;
  let lastStatementTotalMinor = 0;
  let paymentsSinceCloseMinor = 0;

  for (const tx of transactions) {
    if (tx.deletedAt) continue;
    const ts = new Date(tx.occurredAt).getTime();
    if (!Number.isFinite(ts)) continue;

    // Outgoing charges on the credit card
    if (tx.accountId === account.id) {
      const signedCharge =
        tx.type === 'expense' || tx.type === 'transfer'
          ? tx.amountMinor
          : tx.type === 'income'
            ? -tx.amountMinor // Refund on card reduces cycle spend
            : 0;

      if (ts >= openStartMs && ts <= openEndMs) {
        unbilledSpendMinor += signedCharge;
      } else if (ts >= prevStartMs && ts <= prevEndMs) {
        lastStatementTotalMinor += signedCharge;
      }

      if (tx.type === 'income' && ts > prevEndMs) {
        paymentsSinceCloseMinor += tx.amountMinor;
      }
    } else if (tx.type === 'transfer' && tx.toAccountId === account.id && ts > prevEndMs) {
      paymentsSinceCloseMinor += tx.amountMinor;
    }
  }

  unbilledSpendMinor = Math.max(0, Math.min(outstandingMinor, unbilledSpendMinor));
  lastStatementTotalMinor = Math.max(0, lastStatementTotalMinor);

  const cycleUnpaidMinor = Math.max(0, lastStatementTotalMinor - paymentsSinceCloseMinor);
  const balanceMinusUnbilledMinor = Math.max(0, outstandingMinor - unbilledSpendMinor);
  const billedDueMinor = Math.min(
    outstandingMinor,
    Math.max(cycleUnpaidMinor, balanceMinusUnbilledMinor)
  );

  const utilizationPercent =
    creditLimitMinor > 0
      ? Math.round((outstandingMinor / creditLimitMinor) * 1000) / 10
      : 0;
  const overThirtyPercent = creditLimitMinor > 0 && utilizationPercent > 30;
  let utilizationLevel: UtilizationLevel = 'healthy';
  if (utilizationPercent >= 75) utilizationLevel = 'critical';
  else if (utilizationPercent > 30) utilizationLevel = 'high';
  else if (utilizationPercent > 15) utilizationLevel = 'elevated';

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueStart = new Date(
    cycle.nextDueDate.getFullYear(),
    cycle.nextDueDate.getMonth(),
    cycle.nextDueDate.getDate()
  ).getTime();
  const daysUntilDue = Math.round((dueStart - todayStart) / (24 * 60 * 60 * 1000));
  const isOverdue = billedDueMinor > 0 && daysUntilDue < 0;
  const isDueSoon = billedDueMinor > 0 && daysUntilDue >= 0 && daysUntilDue <= 5;

  return {
    accountId: account.id,
    creditLimitMinor,
    outstandingMinor,
    availableCreditMinor,
    billedDueMinor,
    unbilledSpendMinor,
    lastStatementTotalMinor,
    paymentsSinceCloseMinor,
    utilizationPercent,
    utilizationLevel,
    overThirtyPercent,
    daysUntilDue,
    isDueSoon,
    isOverdue,
    cycle
  };
}

const CARD_BILL_PAYMENT_TEXT_REGEX =
  /\b(?:credit\s*card\s*(?:bill|payment|pymt|dues)|cc\s*(?:bill|payment|pymt)|card\s*bill\s*payment|cred\s*pay|bill\s*payment\s+towards\s+(?:your\s+)?card|payment\s+received\s+on\s+(?:your\s+)?credit\s*card)\b/i;

export function isCardBillPaymentText(rawText: string): boolean {
  return CARD_BILL_PAYMENT_TEXT_REGEX.test(rawText);
}

/**
 * Matches an incoming debit/credit alert with an opposite recent ledger entry within 30 minutes
 * across a different user account so self-transfers & credit card bill payments merge into a single Transfer.
 */
export function findSelfTransferCounterpart(
  incoming: {
    type: 'expense' | 'income';
    amountMinor: number;
    accountId: string;
    occurredAtIso: string;
  },
  recentTransactions: readonly Transaction[],
  windowMs = 30 * 60 * 1000
): Transaction | null {
  const incomingTs = new Date(incoming.occurredAtIso).getTime();
  if (!Number.isFinite(incomingTs) || incoming.amountMinor <= 0) return null;

  const expectedType = incoming.type === 'expense' ? 'income' : 'expense';
  let bestMatch: Transaction | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (const tx of recentTransactions) {
    if (tx.deletedAt) continue;
    if (tx.type !== expectedType) continue;
    if (tx.amountMinor !== incoming.amountMinor) continue;
    if (tx.accountId === incoming.accountId) continue;

    const txTs = new Date(tx.occurredAt).getTime();
    if (!Number.isFinite(txTs)) continue;
    const diff = Math.abs(incomingTs - txTs);
    if (diff <= windowMs && diff < bestDiff) {
      bestDiff = diff;
      bestMatch = tx;
    }
  }
  return bestMatch;
}
