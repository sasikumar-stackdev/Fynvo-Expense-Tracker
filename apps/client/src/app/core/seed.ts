import { Account, AppSettings, Category } from '@fynvo/shared';

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function createDefaultSettings(): AppSettings {
  return {
    currencyCode: 'INR',
    currencySymbol: '₹',
    currencyPosition: 'prefix',
    decimalPlaces: 2,
    themeMode: 'system',
    accentColor: '#1b6b46',
    fontFamily: 'jakarta',
    fontScale: 'default',
    firstDayOfMonth: 1,
    firstDayOfWeek: 1,
    passcodeHash: null,
    biometricEnabled: false,
    deviceLockEnabled: false,
    reminderEnabled: false,
    reminderTime: '20:00',
    lastSyncAt: null,
    autoCaptureEnabled: false,
    autoPostCaptured: false,
    capturePopupEnabled: true,
    defaultCaptureAccountId: null,
    autoBackupFrequency: 'weekly',
    autoBackupMaxCopies: 5,
    autoBackupFolderUri: null,
    autoBackupFolderLabel: 'Documents/Fynvo Backups',
    lastAutoBackupAt: null,
    monthlySafeSpendBaseMinor: null,
    includeGoalReserveInSafeSpend: true,
    includeRecurringBillsInSafeSpend: true
  };
}

export function createSeedAccounts(nowIso: string): Account[] {
  return [
    {
      id: 'acc-cash',
      name: 'Cash',
      icon: 'cash-outline',
      color: '#2e7d32',
      initialBalanceMinor: 0,
      includeInTotal: true,
      sortOrder: 1,
      updatedAt: nowIso,
      deletedAt: null
    },
    {
      id: 'acc-card',
      name: 'Card',
      icon: 'card-outline',
      color: '#1976d2',
      initialBalanceMinor: 0,
      includeInTotal: true,
      sortOrder: 2,
      updatedAt: nowIso,
      deletedAt: null
    },
    {
      id: 'acc-savings',
      name: 'Savings',
      icon: 'wallet-outline',
      color: '#6a1b9a',
      initialBalanceMinor: 0,
      includeInTotal: true,
      sortOrder: 3,
      updatedAt: nowIso,
      deletedAt: null
    }
  ];
}

export function createSeedCategories(nowIso: string): Category[] {
  const expenseSeeds: Array<[string, string, string, string]> = [
    ['cat-exp-bills', 'Bills', 'receipt-outline', '#ef6c00'],
    ['cat-exp-car', 'Car', 'car-outline', '#546e7a'],
    ['cat-exp-clothing', 'Clothing', 'shirt-outline', '#8e24aa'],
    ['cat-exp-education', 'Education', 'school-outline', '#3949ab'],
    ['cat-exp-entertainment', 'Entertainment', 'film-outline', '#d81b60'],
    ['cat-exp-food', 'Food', 'restaurant-outline', '#e53935'],
    ['cat-exp-health', 'Health', 'medkit-outline', '#00897b'],
    ['cat-exp-home', 'Home', 'home-outline', '#6d4c41'],
    ['cat-exp-insurance', 'Insurance', 'shield-checkmark-outline', '#039be5'],
    ['cat-exp-shopping', 'Shopping', 'bag-handle-outline', '#fb8c00'],
    ['cat-exp-social', 'Social', 'people-outline', '#7cb342'],
    ['cat-exp-sport', 'Sport', 'fitness-outline', '#43a047'],
    ['cat-exp-tax', 'Tax', 'document-text-outline', '#5e35b1'],
    ['cat-exp-telephone', 'Telephone', 'phone-portrait-outline', '#00acc1'],
    ['cat-exp-transport', 'Transportation', 'bus-outline', '#1e88e5']
  ];

  const incomeSeeds: Array<[string, string, string, string]> = [
    ['cat-inc-awards', 'Awards', 'trophy-outline', '#f9a825'],
    ['cat-inc-coupons', 'Coupons', 'ticket-outline', '#7cb342'],
    ['cat-inc-grants', 'Grants', 'ribbon-outline', '#00897b'],
    ['cat-inc-refunds', 'Refunds', 'refresh-outline', '#039be5'],
    ['cat-inc-rental', 'Rental', 'home-outline', '#6d4c41'],
    ['cat-inc-salary', 'Salary', 'briefcase-outline', '#2e7d32'],
    ['cat-inc-sale', 'Sale', 'pricetag-outline', '#5e35b1']
  ];

  const expenses: Category[] = expenseSeeds.map(([id, name, icon, color], idx) => ({
    id,
    name,
    type: 'expense',
    icon,
    color,
    sortOrder: idx + 1,
    updatedAt: nowIso,
    deletedAt: null
  }));

  const incomes: Category[] = incomeSeeds.map(([id, name, icon, color], idx) => ({
    id,
    name,
    type: 'income',
    icon,
    color,
    sortOrder: idx + 1,
    updatedAt: nowIso,
    deletedAt: null
  }));

  return [...expenses, ...incomes];
}
