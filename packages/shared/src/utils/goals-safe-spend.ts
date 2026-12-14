import { GoalPot, RecurringRule } from '../models/entities.js';
import { advanceRecurringIsoDate } from './transaction-parser.js';

export type SafeToSpendSource = 'custom' | 'budgets' | 'income' | 'unset';
export type SafeToSpendStatus = 'on_track' | 'tight' | 'overspent' | 'needs_setup';

export interface SafeToSpendInput {
  now?: Date;
  monthIncomeMinor: number;
  monthExpenseMinor: number;
  todayExpenseMinor: number;
  totalBudgetedMinor: number;
  customBaseMinor?: number | null;
  upcomingRecurringExpensesMinor: number;
  monthlyGoalReserveMinor: number;
  includeGoalReserve?: boolean;
  includeRecurringBills?: boolean;
}

export interface SafeToSpendSummary {
  source: SafeToSpendSource;
  status: SafeToSpendStatus;
  basePoolMinor: number;
  committedUpcomingBillsMinor: number;
  committedGoalsMinor: number;
  spentSoFarMinor: number;
  spentBeforeTodayMinor: number;
  todaySpentMinor: number;
  remainingPoolMinor: number;
  daysRemainingInCycle: number;
  dailyAllowanceMinor: number;
  todayRemainingMinor: number;
}

export interface GoalPotProjection {
  progressRatio: number;
  remainingMinor: number;
  isCompleted: boolean;
  daysUntilTarget: number | null;
  requiredDailyMinor: number | null;
  requiredMonthlyMinor: number | null;
  estimatedMonthsAtAutoSave: number | null;
  paceStatus: 'completed' | 'on_pace' | 'behind' | 'no_deadline';
}

export const GOAL_POT_PRESETS: ReadonlyArray<{ icon: string; color: string; label: string }> = [
  { icon: 'shield-checkmark-outline', color: '#1b6b46', label: 'Emergency' },
  { icon: 'airplane-outline', color: '#0284c7', label: 'Travel' },
  { icon: 'home-outline', color: '#7c3aed', label: 'Home' },
  { icon: 'car-outline', color: '#ea580c', label: 'Vehicle' },
  { icon: 'laptop-outline', color: '#334155', label: 'Tech' },
  { icon: 'school-outline', color: '#2563eb', label: 'Education' },
  { icon: 'gift-outline', color: '#db2777', label: 'Gift' },
  { icon: 'rocket-outline', color: '#059669', label: 'Milestone' }
];

/**
 * Sums upcoming active expense recurring rules due strictly after `now` through the end of the current month.
 */
export function computeUpcomingRecurringExpenseMinor(
  rules: readonly RecurringRule[],
  now = new Date()
): number {
  const nowMs = now.getTime();
  const cycleEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const cycleEndMs = cycleEnd.getTime();
  let total = 0;

  for (const rule of rules) {
    if (rule.deletedAt || !rule.isActive || rule.type !== 'expense' || rule.amountMinor <= 0) {
      continue;
    }
    let cursorIso = rule.nextRunAt;
    for (let i = 0; i < 40; i += 1) {
      const ts = new Date(cursorIso).getTime();
      if (!Number.isFinite(ts) || ts > cycleEndMs) {
        break;
      }
      if (ts > nowMs) {
        total += Math.round(rule.amountMinor);
      }
      const nextIso = advanceRecurringIsoDate(cursorIso, rule.frequency);
      if (nextIso === cursorIso) break;
      cursorIso = nextIso;
    }
  }
  return total;
}

/**
 * Sums monthly planned savings targets across active, uncompleted Goal Pots.
 */
export function computeActiveGoalMonthlyReserveMinor(pots: readonly GoalPot[]): number {
  let total = 0;
  for (const pot of pots) {
    if (pot.deletedAt || pot.isArchived) continue;
    if (pot.savedMinor >= pot.targetMinor) continue;
    if (pot.monthlyAutoSaveMinor > 0) {
      total += Math.round(pot.monthlyAutoSaveMinor);
    }
  }
  return total;
}

/**
 * Computes Safe-to-Spend Daily Allowance anchored to start-of-today pool so spending today
 * reduces `todayRemainingMinor` cleanly without shrinking `dailyAllowanceMinor` mid-day.
 */
export function computeSafeToSpend(input: SafeToSpendInput): SafeToSpendSummary {
  const now = input.now ?? new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysRemainingInCycle = Math.max(1, daysInMonth - now.getDate() + 1);

  const customBase = Math.max(0, Math.round(input.customBaseMinor ?? 0));
  const budgetsBase = Math.max(0, Math.round(input.totalBudgetedMinor));
  const incomeBase = Math.max(0, Math.round(input.monthIncomeMinor));

  let source: SafeToSpendSource = 'unset';
  let basePoolMinor = 0;
  if (customBase > 0) {
    source = 'custom';
    basePoolMinor = customBase;
  } else if (budgetsBase > 0) {
    source = 'budgets';
    basePoolMinor = budgetsBase;
  } else if (incomeBase > 0) {
    source = 'income';
    basePoolMinor = incomeBase;
  }

  const includeGoals = input.includeGoalReserve ?? true;
  const includeBills = input.includeRecurringBills ?? true;
  const committedGoalsMinor = includeGoals ? Math.max(0, Math.round(input.monthlyGoalReserveMinor)) : 0;
  const committedUpcomingBillsMinor = includeBills
    ? Math.max(0, Math.round(input.upcomingRecurringExpensesMinor))
    : 0;

  const spentSoFarMinor = Math.max(0, Math.round(input.monthExpenseMinor));
  const todaySpentMinor = Math.max(0, Math.round(input.todayExpenseMinor));
  const spentBeforeTodayMinor = Math.max(0, spentSoFarMinor - todaySpentMinor);

  if (source === 'unset') {
    return {
      source,
      status: 'needs_setup',
      basePoolMinor: 0,
      committedUpcomingBillsMinor,
      committedGoalsMinor,
      spentSoFarMinor,
      spentBeforeTodayMinor,
      todaySpentMinor,
      remainingPoolMinor: 0,
      daysRemainingInCycle,
      dailyAllowanceMinor: 0,
      todayRemainingMinor: 0
    };
  }

  const committedTotal = committedGoalsMinor + committedUpcomingBillsMinor;
  const remainingPoolBeforeToday = basePoolMinor - committedTotal - spentBeforeTodayMinor;
  const remainingPoolMinor = basePoolMinor - committedTotal - spentSoFarMinor;
  const dailyAllowanceMinor = Math.floor(remainingPoolBeforeToday / daysRemainingInCycle);
  const todayRemainingMinor = dailyAllowanceMinor - todaySpentMinor;

  let status: SafeToSpendStatus = 'on_track';
  if (remainingPoolMinor < 0 || todayRemainingMinor < 0) {
    status = 'overspent';
  } else if (dailyAllowanceMinor > 0 && todayRemainingMinor <= Math.round(dailyAllowanceMinor * 0.25)) {
    status = 'tight';
  }

  return {
    source,
    status,
    basePoolMinor,
    committedUpcomingBillsMinor,
    committedGoalsMinor,
    spentSoFarMinor,
    spentBeforeTodayMinor,
    todaySpentMinor,
    remainingPoolMinor,
    daysRemainingInCycle,
    dailyAllowanceMinor,
    todayRemainingMinor
  };
}

export function computeGoalPotProjection(pot: GoalPot, now = new Date()): GoalPotProjection {
  const targetMinor = Math.max(1, Math.round(pot.targetMinor));
  const savedMinor = Math.max(0, Math.round(pot.savedMinor));
  const remainingMinor = Math.max(0, targetMinor - savedMinor);
  const isCompleted = savedMinor >= targetMinor;
  const progressRatio = Math.min(1, savedMinor / targetMinor);

  const autoSave = Math.max(0, Math.round(pot.monthlyAutoSaveMinor));
  const estimatedMonthsAtAutoSave =
    !isCompleted && autoSave > 0 ? Math.ceil(remainingMinor / autoSave) : null;

  if (isCompleted) {
    return {
      progressRatio: 1,
      remainingMinor: 0,
      isCompleted: true,
      daysUntilTarget: 0,
      requiredDailyMinor: 0,
      requiredMonthlyMinor: 0,
      estimatedMonthsAtAutoSave: 0,
      paceStatus: 'completed'
    };
  }

  if (!pot.targetDate) {
    return {
      progressRatio,
      remainingMinor,
      isCompleted: false,
      daysUntilTarget: null,
      requiredDailyMinor: null,
      requiredMonthlyMinor: null,
      estimatedMonthsAtAutoSave,
      paceStatus: 'no_deadline'
    };
  }

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetParsed = new Date(`${pot.targetDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(targetParsed.getTime())) {
    return {
      progressRatio,
      remainingMinor,
      isCompleted: false,
      daysUntilTarget: null,
      requiredDailyMinor: null,
      requiredMonthlyMinor: null,
      estimatedMonthsAtAutoSave,
      paceStatus: 'no_deadline'
    };
  }

  const diffDays = Math.max(
    1,
    Math.ceil((targetParsed.getTime() - todayMidnight) / (24 * 60 * 60 * 1000)) + 1
  );
  const requiredDailyMinor = Math.ceil(remainingMinor / diffDays);
  const approxMonths = Math.max(1, diffDays / 30);
  const requiredMonthlyMinor = Math.ceil(remainingMinor / approxMonths);
  const paceStatus =
    autoSave > 0 && autoSave >= requiredMonthlyMinor
      ? 'on_pace'
      : autoSave > 0
        ? 'behind'
        : 'no_deadline';

  return {
    progressRatio,
    remainingMinor,
    isCompleted: false,
    daysUntilTarget: diffDays,
    requiredDailyMinor,
    requiredMonthlyMinor,
    estimatedMonthsAtAutoSave,
    paceStatus
  };
}
