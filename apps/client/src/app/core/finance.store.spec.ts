import { TestBed } from '@angular/core/testing';
import { AutoBackupService } from './auto-backup.service';
import { FinanceStore } from './finance.store';
import { ImportService } from './import.service';
import { PinService } from './pin.service';
import { ACCENT_PRESETS, FONT_PRESETS, FONT_SCALES, ThemeService } from './theme.service';

describe('FinanceStore & Automation', () => {
  let store: FinanceStore;
  let importService: ImportService;
  let autoBackup: AutoBackupService;
  let pinService: PinService;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    store = TestBed.inject(FinanceStore);
    importService = TestBed.inject(ImportService);
    autoBackup = TestBed.inject(AutoBackupService);
    pinService = TestBed.inject(PinService);
    await store.init();
  });

  it('seeds default INR currency and default accounts/categories', () => {
    expect(store.settings().currencyCode).toBe('INR');
    expect(store.settings().currencySymbol).toBe('₹');
    expect(store.activeAccounts().length).toBeGreaterThanOrEqual(3);
    expect(store.expenseCategories().length).toBeGreaterThanOrEqual(10);
    expect(store.incomeCategories().length).toBeGreaterThanOrEqual(5);
  });

  it('computes account balances and excludes transfers from income/expense totals', async () => {
    const accounts = store.activeAccounts();
    const cash = accounts[0]!;
    const card = accounts[1]!;
    const salaryCat = store.incomeCategories()[0]!;
    const foodCat = store.expenseCategories()[0]!;

    const nowIso = new Date().toISOString();
    const baselineIncome = store.periodTotals().incomeMinor;
    const baselineExpense = store.periodTotals().expenseMinor;

    await store.saveTransaction({
      type: 'income',
      amountMinor: 100000,
      accountId: card.id,
      toAccountId: null,
      categoryId: salaryCat.id,
      note: 'Salary',
      occurredAt: nowIso
    });

    await store.saveTransaction({
      type: 'expense',
      amountMinor: 25000,
      accountId: cash.id,
      toAccountId: null,
      categoryId: foodCat.id,
      note: 'Dinner',
      occurredAt: nowIso
    });

    await store.saveTransaction({
      type: 'transfer',
      amountMinor: 30000,
      accountId: card.id,
      toAccountId: cash.id,
      categoryId: null,
      note: 'ATM withdrawal',
      occurredAt: nowIso
    });

    const totals = store.periodTotals();
    expect(totals.incomeMinor - baselineIncome).toBe(100000);
    expect(totals.expenseMinor - baselineExpense).toBe(25000);
  });

  it('captures UPI notifications into Pending Review, prevents duplicates, and approves to ledger', async () => {
    await store.updateSettings({ autoPostCaptured: false });
    const draftsBefore = store.pendingDrafts().length;
    const uniqueAmount = 742 + Math.floor(Math.random() * 100);
    const alert = `Paid ₹${uniqueAmount}.00 to Swiggy via GPay`;

    const first = await store.ingestCapturedText(alert, 'notification');
    expect(first).toBe('draft');
    expect(store.pendingDrafts().length).toBe(draftsBefore + 1);

    const dup = await store.ingestCapturedText(alert, 'notification');
    expect(dup).toBe('duplicate');

    const latestDraft = store.pendingDrafts()[0]!;
    const tx = await store.approveDraft(latestDraft.id);
    expect(tx).toBeTruthy();
    expect(tx!.amountMinor).toBe(uniqueAmount * 100);
  });

  it('parses CSV rows with auto-categorization', () => {
    const csv = `"TIME","TYPE","AMOUNT","CATEGORY","ACCOUNT","NOTES"\n"Dec 01, 2026 3:38 PM","(-) Expense","72.00","Food","Cash","veggies"`;
    const rows = importService.parseCsvText(csv);
    expect(rows.length).toBe(1);
    expect(rows[0]!.type).toBe('expense');
    expect(rows[0]!.amountMinor).toBe(7200);
  });

  it('parses Indian bank Excel matrix rows below metadata preamble with serial dates', () => {
    const matrix: unknown[][] = [
      ['HDFC BANK LIMITED', '', '', '', ''],
      ['Account Statement', 'From 01/11/2026 To 30/11/2026', '', '', ''],
      ['Account No :', 'XXXX1234', '', '', ''],
      ['', '', '', '', ''],
      ['Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.'],
      ['01/11/2026', 'Opening Balance', '', '', '25000.00'],
      ['15/11/2026', 'UPI-SWIGGY-ORDER', '123456', '420.50', ''],
      [46350, 'NEFT CR SALARY ACME CORP', '998877', '', 75000]
    ];

    const rows = importService.parseMatrixRows(matrix);
    expect(rows.length).toBe(2);
    expect(rows[0]!.type).toBe('expense');
    expect(rows[0]!.amountMinor).toBe(42050);
    expect(rows[0]!.note).toBe('Swiggy');
    expect(rows[0]!.rawNote).toContain('SWIGGY');
    expect(rows[1]!.type).toBe('income');
    expect(rows[1]!.amountMinor).toBe(7500000);
    expect(rows[1]!.occurredAt.startsWith('2026-11-')).toBeTrue();
  });

  it('handles native popup resolutions (approved, dismissed, pending)', async () => {
    const base = Math.floor(Math.random() * 1000) + 7000;

    const dismissed = await store.ingestCapturedTextDetailed(
      `Paid ₹${base} to Swiggy via GPay`,
      'notification',
      new Date().toISOString(),
      { draftId: 'native-dismissed', resolution: 'dismissed' }
    );
    expect(dismissed.status).toBe('ignored');

    const approved = await store.ingestCapturedTextDetailed(
      `Paid ₹${base + 1} to Zomato via GPay`,
      'notification',
      new Date().toISOString(),
      { draftId: 'native-approved', resolution: 'approved' }
    );
    expect(approved.status).toBe('saved');
    expect(approved.transaction?.amountMinor).toBe((base + 1) * 100);

    const pending = await store.ingestCapturedTextDetailed(
      `Paid ₹${base + 2} to Uber via GPay`,
      'notification',
      new Date().toISOString(),
      { draftId: 'native-pending-id', resolution: 'pending' }
    );
    expect(pending.status).toBe('draft');
    expect(pending.draft?.id).toBe('native-pending-id');
  });

  it('bulk soft-deletes multiple transactions by id', async () => {
    const acc = store.activeAccounts()[0]!;
    const cat = store.expenseCategories()[0]!;
    const nowIso = new Date().toISOString();
    const tx1 = await store.saveTransaction({
      type: 'expense',
      amountMinor: 1100,
      accountId: acc.id,
      toAccountId: null,
      categoryId: cat.id,
      note: 'Bulk clear item 1',
      occurredAt: nowIso
    });
    const tx2 = await store.saveTransaction({
      type: 'expense',
      amountMinor: 2200,
      accountId: acc.id,
      toAccountId: null,
      categoryId: cat.id,
      note: 'Bulk clear item 2',
      occurredAt: nowIso
    });

    const cleared = await store.deleteTransactions([tx1.id, tx2.id]);
    expect(cleared).toBe(2);
    expect(store.activeTransactions().some((t) => t.id === tx1.id || t.id === tx2.id)).toBeFalse();
  });

  it('supports itemized line-item CRUD per record with auto-synced total', async () => {
    const acc = store.activeAccounts()[0]!;
    const cat = store.expenseCategories()[0]!;
    const nowIso = new Date().toISOString();

    const parent = await store.saveTransaction({
      type: 'expense',
      amountMinor: 50000,
      accountId: acc.id,
      toAccountId: null,
      categoryId: cat.id,
      note: 'Supermarket',
      occurredAt: nowIso
    });

    const withFirst = await store.upsertTransactionItem(parent.id, {
      title: 'Vegetables',
      amountMinor: 30000,
      quantity: 1
    });
    expect(withFirst?.items?.length).toBe(1);
    expect(withFirst?.amountMinor).toBe(30000);

    const withSecond = await store.upsertTransactionItem(parent.id, {
      title: 'Milk',
      amountMinor: 12000,
      quantity: 2,
      note: 'Toned 1L'
    });
    expect(withSecond?.items?.length).toBe(2);
    expect(withSecond?.amountMinor).toBe(42000);

    const edited = await store.upsertTransactionItem(parent.id, {
      id: withFirst!.items![0]!.id,
      title: 'Vegetables & Fruits',
      amountMinor: 35000,
      quantity: 1
    });
    expect(edited?.amountMinor).toBe(47000);

    const afterDelete = await store.deleteTransactionItem(parent.id, withSecond!.items![1]!.id);
    expect(afterDelete?.items?.length).toBe(1);
    expect(afterDelete?.amountMinor).toBe(35000);
  });

  it('tracks Splitwise-style group expenses, pairwise balances, settlements, and simplified debts', async () => {
    const selfId = store.selfSplitMemberId();
    const alex = await store.saveSplitMember({ name: 'Alex Test', phoneOrUpi: 'alex@upi' });
    const priya = await store.saveSplitMember({ name: 'Priya Test' });

    const group = await store.saveSplitGroup({
      name: 'Goa Trip Test',
      memberIds: [selfId, alex.id, priya.id],
      simplifyDebts: true
    });

    // You pay ₹300 split equally (₹100 each) => Alex owes you ₹100, Priya owes you ₹100
    await store.saveSplitExpense({
      groupId: group.id,
      title: 'Hotel Dinner',
      totalMinor: 30000,
      splitMode: 'equal',
      payers: [{ memberId: selfId, paidMinor: 30000 }],
      shares: [
        { memberId: selfId, owedMinor: 10000 },
        { memberId: alex.id, owedMinor: 10000 },
        { memberId: priya.id, owedMinor: 10000 }
      ],
      occurredAt: new Date().toISOString()
    });

    expect(store.splitBalancesByMember().get(alex.id)).toBe(10000);
    expect(store.splitBalancesByMember().get(priya.id)).toBe(10000);
    expect(store.getGroupSelfNetMinor(group.id)).toBe(20000);
    expect(store.getGroupDebts(group.id).length).toBe(2);

    // Alex pays you back ₹100 (recorded in personal ledger too)
    const cash = store.activeAccounts()[0]!;
    const settlement = await store.settleUpMember({
      otherMemberId: alex.id,
      amountMinor: 10000,
      direction: 'they_paid',
      groupId: group.id,
      accountId: cash.id,
      recordInLedger: true,
      note: 'UPI settlement'
    });

    expect(settlement.isSettlement).toBeTrue();
    expect(settlement.linkedTransactionId).toBeTruthy();
    expect(store.splitBalancesByMember().get(alex.id) ?? 0).toBe(0);
    expect(store.getGroupSelfNetMinor(group.id)).toBe(10000);
  });

  it('auto-learns merchant rules, cleans messy CSV narrations, and applies custom auto-split rules', async () => {
    const foodCat =
      store.expenseCategories().find((c) => c.name.toLowerCase() === 'food') ??
      store.expenseCategories()[0]!;
    const targetAcc = store.activeAccounts()[1] ?? store.activeAccounts()[0]!;
    const roommate = await store.saveSplitMember({ name: 'Roommate Sam' });

    // Without a custom rule, CSV clean formatter turns messy narration into clean payee name
    const rawCsv = `"DATE","TYPE","AMOUNT","CATEGORY","ACCOUNT","NOTES"\n"2026-12-10","Expense","80.00","","","UPI/43412/PAYTMQR28X/RAJU TEA"`;
    const firstRows = importService.parseCsvText(rawCsv);
    expect(firstRows[0]!.note).toBe('Raju Tea');

    // Simulate user correcting payee to "Raju Chai", picking Food & HDFC account
    const learned = await store.learnMerchantRuleFromCorrection({
      rawSource: 'UPI/43412/PAYTMQR28X/RAJU TEA',
      cleanName: 'Raju Chai',
      categoryId: foodCat.id,
      accountId: targetAcc.id
    });
    expect(learned).toBeTruthy();
    expect(learned!.matchPattern).toBe('raju tea');
    expect(learned!.cleanName).toBe('Raju Chai');

    // Subsequent CSV import automatically uses the learned rule
    const secondRows = importService.parseCsvText(rawCsv);
    expect(secondRows[0]!.note).toBe('Raju Chai');
    expect(secondRows[0]!.categoryId).toBe(foodCat.id);
    expect(secondRows[0]!.accountId).toBe(targetAcc.id);

    // Custom rule with auto-split creates a linked 50/50 SplitExpense automatically on alert capture
    await store.saveMerchantRule({
      matchPattern: 'rooftop cafe',
      cleanName: 'Rooftop Cafe',
      categoryId: foodCat.id,
      accountId: targetAcc.id,
      autoSplitMemberIds: [roommate.id]
    });

    const prevAutoPost = store.settings().autoPostCaptured;
    await store.updateSettings({ autoPostCaptured: true });
    try {
      const balanceBefore = store.splitBalancesByMember().get(roommate.id) ?? 0;
      const captureRes = await store.ingestCapturedTextDetailed(
        'Paid ₹600.00 to Rooftop Cafe via GPay',
        'notification'
      );
      expect(captureRes.status).toBe('saved');
      expect(captureRes.transaction?.note).toBe('Rooftop Cafe');
      expect(captureRes.transaction?.categoryId).toBe(foodCat.id);
      expect((store.splitBalancesByMember().get(roommate.id) ?? 0) - balanceBefore).toBe(30000);
    } finally {
      await store.updateSettings({ autoPostCaptured: prevAutoPost });
    }
  });

  it('runs configurable rolling local auto-backups and preserves v1.0 upgrade compatibility on restore', async () => {
    const prevFreq = store.settings().autoBackupFrequency;
    const prevCopies = store.settings().autoBackupMaxCopies;
    const preRestorePayload = store.createBackupPayload();
    try {
      await store.updateSettings({ autoBackupFrequency: 'daily', autoBackupMaxCopies: 2 });

      const t1 = new Date('2026-12-01T10:00:00.000Z');
      const t2 = new Date('2026-12-02T10:00:00.000Z');
      const t3 = new Date('2026-12-03T10:00:00.000Z');

      const r1 = await autoBackup.performBackup(t1);
      const r2 = await autoBackup.performBackup(t2);
      const r3 = await autoBackup.performBackup(t3);

      expect(r1.saved).toBeTrue();
      expect(r2.saved).toBeTrue();
      expect(r3.saved).toBeTrue();
      expect(autoBackup.recentCopies().length).toBeLessThanOrEqual(2);
      expect(store.settings().lastAutoBackupAt).toBe(t3.toISOString());

      // Restore a v1.0 backup (no splits, no merchantRules, legacy passcodeHash set)
      const v1Backup = {
        version: 1,
        exportedAt: '2026-10-01T00:00:00.000Z',
        settings: {
          ...store.settings(),
          passcodeHash: 'legacy-v1-pin-hash',
          biometricEnabled: false,
          deviceLockEnabled: undefined
        },
        accounts: store.activeAccounts(),
        categories: store.activeCategories(),
        transactions: store.activeTransactions(),
        budgets: store.activeBudgets()
      };
      await store.restoreBackupPayload(v1Backup);

      expect(store.settings().deviceLockEnabled).toBeTrue();
      expect(store.settings().passcodeHash).toBeNull();
      expect(store.selfSplitMember()).toBeTruthy();
      expect(pinService.deviceLockEnabled()).toBeTrue();
      // On non-Android web test runner without native BiometricPrompt, evaluateStartupLock keeps unlocked safely
      pinService.evaluateStartupLock();
      expect(pinService.isLocked()).toBeFalse();
    } finally {
      await store.restoreBackupPayload(preRestorePayload);
      await store.updateSettings({
        deviceLockEnabled: false,
        biometricEnabled: false,
        passcodeHash: null,
        autoBackupFrequency: prevFreq ?? 'weekly',
        autoBackupMaxCopies: prevCopies ?? 5
      });
    }
  });

  it('clears already-drained Pending Auto-Captured drafts when native Save or Dismiss resolution arrives and ignores dismissed duplicates', async () => {
    await store.updateSettings({ autoPostCaptured: false });
    const base = Math.floor(Math.random() * 1000) + 8100;

    // 1. Draft ingested as pending (queue drained early), then user taps Dismiss on overlay/notification
    const d1 = await store.ingestCapturedTextDetailed(
      `Paid ₹${base}.00 to Fattoush via GPay`,
      'notification',
      new Date().toISOString(),
      { draftId: 'overlay-dismiss-1', resolution: 'pending' }
    );
    expect(d1.status).toBe('draft');
    expect(store.pendingDrafts().some((d) => d.id === 'overlay-dismiss-1')).toBeTrue();

    const appliedDismiss = await store.applyNativeResolution({
      id: 'overlay-dismiss-1',
      resolution: 'dismissed'
    });
    expect(appliedDismiss).toBeTrue();
    expect(store.pendingDrafts().some((d) => d.id === 'overlay-dismiss-1')).toBeFalse();

    // Duplicate re-post of the dismissed alert should be ignored cleanly
    const rePosted = await store.ingestCapturedTextDetailed(
      `Paid ₹${base}.00 to Fattoush via GPay`,
      'notification'
    );
    expect(rePosted.status).toBe('ignored');

    // 2. Draft ingested as pending, then user edits payee, account, type, and category inside overlay before Save
    const d2 = await store.ingestCapturedTextDetailed(
      `Paid ₹${base + 5}.00 to ZOMATOORDER via GPay`,
      'notification',
      new Date().toISOString(),
      { draftId: 'overlay-approve-1', resolution: 'pending' }
    );
    expect(d2.status).toBe('draft');
    const targetCat = store.incomeCategories()[0]!.id;
    const targetAcc = store.activeAccounts()[1]?.id ?? store.activeAccounts()[0]!.id;

    const appliedApprove = await store.applyNativeResolution({
      id: 'overlay-approve-1',
      resolution: 'approved',
      categoryId: targetCat,
      accountId: targetAcc,
      type: 'income',
      note: 'Zomato Cashback'
    });
    expect(appliedApprove).toBeTrue();
    expect(store.pendingDrafts().some((d) => d.id === 'overlay-approve-1')).toBeFalse();
    const savedTx = store.activeTransactions().find((t) => t.amountMinor === (base + 5) * 100);
    expect(savedTx).toBeTruthy();
    expect(savedTx!.type).toBe('income');
    expect(savedTx!.note).toBe('Zomato Cashback');
    expect(savedTx!.categoryId).toBe(targetCat);
    expect(savedTx!.accountId).toBe(targetAcc);
    // Also verify popup edit automatically learned a merchant rule for Zomatoorder -> Zomato Cashback
    expect(
      store.activeMerchantRules().some((r) => r.cleanName === 'Zomato Cashback')
    ).toBeTrue();

    // 3. Cross-app alert dedupe: slow HDFC SMS for the same ₹(base + 10) expense within 2 minutes is ignored as duplicate
    const gpayExp = await store.ingestCapturedTextDetailed(
      `Paid ₹${base + 10}.00 to Fattoush via GPay`,
      'notification',
      new Date().toISOString(),
      { draftId: 'overlay-approve-2', resolution: 'pending' }
    );
    expect(gpayExp.status).toBe('draft');
    await store.applyNativeResolution({
      id: 'overlay-approve-2',
      resolution: 'approved'
    });

    const hdfcCopy = await store.ingestCapturedTextDetailed(
      `Sent Rs.${base + 10}.00\nFrom HDFC Bank A/C *6026\nTo FATTOUSH RESTAURANT AND G`,
      'notification',
      new Date(Date.now() + 45_000).toISOString()
    );
    expect(hdfcCopy.status).toBe('duplicate');
  });

  it('applies all accent themes cleanly in both light and dark modes with readable contrast', () => {
    const themeService = TestBed.inject(ThemeService);
    const rootStyle = document.documentElement.style;

    for (const preset of ACCENT_PRESETS) {
      themeService.applyMode('light', preset.hex);
      expect(themeService.isDark()).toBeFalse();
      expect(document.documentElement.classList.contains('ion-palette-dark')).toBeFalse();
      expect(rootStyle.getPropertyValue('color-scheme').trim()).toBe('light');
      expect(rootStyle.getPropertyValue('--mm-accent-readable').trim().toLowerCase()).toBe(preset.hex.toLowerCase());
      expect(rootStyle.getPropertyValue('--mm-header-bg')).toContain('gradient');

      themeService.applyMode('dark', preset.hex);
      expect(themeService.isDark()).toBeTrue();
      expect(document.documentElement.classList.contains('ion-palette-dark')).toBeTrue();
      expect(rootStyle.getPropertyValue('color-scheme').trim()).toBe('dark');
      expect(rootStyle.getPropertyValue('--mm-accent-readable').trim().toLowerCase()).toBe(preset.darkPrimary.toLowerCase());
      expect(rootStyle.getPropertyValue('--mm-header-bg')).toContain('gradient');
    }

    // Restore system theme after test
    themeService.applyMode(
      store.settings().themeMode,
      store.settings().accentColor,
      store.settings().fontFamily,
      store.settings().fontScale
    );
  });

  it('applies custom font families and reading scales to root typography CSS variables', async () => {
    const themeService = TestBed.inject(ThemeService);
    const rootStyle = document.documentElement.style;

    for (const font of FONT_PRESETS) {
      themeService.applyMode('light', ACCENT_PRESETS[0].hex, font.id, 'default');
      expect(themeService.activeFontFamily()).toBe(font.id);
      expect(rootStyle.getPropertyValue('--mm-font-sans').trim()).toBe(font.stack);
      expect(rootStyle.getPropertyValue('--mm-font-num').trim()).toBe(font.stack);
    }

    for (const scale of FONT_SCALES) {
      themeService.applyMode('dark', ACCENT_PRESETS[0].hex, 'inter', scale.id);
      expect(themeService.activeFontScale()).toBe(scale.id);
      expect(rootStyle.getPropertyValue('--mm-font-scale').trim()).toBe(String(scale.multiplier));
    }

    await store.updateSettings({ fontFamily: 'poppins', fontScale: 'comfortable' });
    expect(store.settings().fontFamily).toBe('poppins');
    expect(store.settings().fontScale).toBe('comfortable');
    expect(themeService.activeFontFamily()).toBe('poppins');
    expect(themeService.activeFontScale()).toBe('comfortable');

    await store.updateSettings({ fontFamily: 'jakarta', fontScale: 'default' });
  });
});
