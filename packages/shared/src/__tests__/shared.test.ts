import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCalculatorExpression } from '../utils/calculator.js';
import {
  formatMinorAmount,
  parseMajorToMinor,
  computeLineItemsTotalMinor,
  normalizeLineItems,
  shouldAutoSyncLineItems
} from '../utils/currency.js';
import {
  advanceRecurringIsoDate,
  extractReceiptTimestampIso,
  findExactDuplicateMatch,
  matchAccountForText,
  matchCategoryForText,
  parseTransactionText
} from '../utils/transaction-parser.js';
import {
  allocateByWeightsMinor,
  allocateEqualMinor,
  allocateItemizedMinor,
  computePairwiseBalancesForSelf,
  computeSimplifiedDebts
} from '../utils/split.js';
import {
  cleanMerchantName,
  extractLearnPattern,
  matchMerchantRule
} from '../utils/merchant-rules.js';
import {
  clampBackupMaxCopies,
  getNextAutoBackupDate,
  isAutoBackupDue
} from '../utils/backup-schedule.js';
import {
  migrateLegacySettings,
  normalizeBackupPayloadForRestore
} from '../utils/migration.js';
import {
  computeActiveGoalMonthlyReserveMinor,
  computeGoalPotProjection,
  computeSafeToSpend,
  computeUpcomingRecurringExpenseMinor
} from '../utils/goals-safe-spend.js';
import {
  computeCreditCardSummary,
  findSelfTransferCounterpart,
  getCreditCardCycleBounds,
  isCardBillPaymentText
} from '../utils/credit-card.js';
import { Account, AppSettings, BackupPayload, Category, GoalPot, MerchantRule, RecurringRule, SplitExpense, Transaction } from '../models/entities.js';

describe('calculator', () => {
  it('evaluates basic arithmetic with operator precedence', () => {
    assert.equal(evaluateCalculatorExpression('100+25×2'), 150);
    assert.equal(evaluateCalculatorExpression('500÷4-25'), 100);
    assert.equal(evaluateCalculatorExpression('12.50+7.50'), 20);
  });

  it('handles division by zero safely', () => {
    assert.equal(evaluateCalculatorExpression('10÷0'), null);
  });
});

describe('currency', () => {
  it('formats INR minor units with Indian numbering', () => {
    const formatted = formatMinorAmount(1250050, {
      symbol: '₹',
      position: 'prefix',
      decimalPlaces: 2,
      currencyCode: 'INR'
    });
    assert.equal(formatted, '₹12,500.50');
  });

  it('parses major string to minor integer safely', () => {
    assert.equal(parseMajorToMinor('199.95', 2), 19995);
  });

  it('normalizes and sums transaction line items in minor units including discounts', () => {
    const clean = normalizeLineItems([
      { id: '1', title: '  Milk ', amountMinor: 6000, quantity: 2 },
      { id: '2', title: '', amountMinor: 500 },
      { id: '3', title: 'Zero', amountMinor: 0 },
      { id: '4', title: 'Veggies', amountMinor: 24500 },
      { id: '5', title: 'Coupon', amountMinor: -5000 }
    ]);
    assert.equal(clean.length, 3);
    assert.equal(clean[0]!.title, 'Milk');
    assert.equal(computeLineItemsTotalMinor(clean), 25500);
    assert.equal(shouldAutoSyncLineItems(54800, []), false);
    assert.equal(shouldAutoSyncLineItems(0, []), true);
    assert.equal(shouldAutoSyncLineItems(25500, clean), true);
    assert.equal(shouldAutoSyncLineItems(30000, clean), false);
  });
});

describe('transaction parser & auto-categorizer', () => {
  it('parses UPI expense alerts and ignores OTP messages', () => {
    const parsed = parseTransactionText('Paid ₹250.50 to Swiggy via GPay from HDFC A/c XX1234');
    assert.ok(parsed);
    assert.equal(parsed.type, 'expense');
    assert.equal(parsed.amountMinor, 25050);
    assert.equal(parsed.merchant, 'Swiggy');

    const otp = parseTransactionText('Your OTP for transaction of Rs. 1500 is 482910. Do not share.');
    assert.equal(otp, null);

    const promoOnly = parseTransactionText('Special offer! Get up to ₹5000 pre-approved loan today.');
    assert.equal(promoOnly, null);

    const debitWithOfferFooter = parseTransactionText(
      'Rs.245.00 debited from HDFC A/c XX1234 to Swiggy. Offer: Get 5% cashback.'
    );
    assert.ok(debitWithOfferFooter);
    assert.equal(debitWithOfferFooter.type, 'expense');
    assert.equal(debitWithOfferFooter.amountMinor, 24500);

    const sbiNoCurrency = parseTransactionText(
      'Dear UPI user A/C X1234 debited by 250.00 on date 04Dec26 trf to SWIGGY Refno 123456'
    );
    assert.ok(sbiNoCurrency);
    assert.equal(sbiNoCurrency.type, 'expense');
    assert.equal(sbiNoCurrency.amountMinor, 25000);
    assert.equal(sbiNoCurrency.merchant, 'SWIGGY');

    const balanceOnly = parseTransactionText('Your A/c XX1234 Avl Bal is Rs.45,000.00 on 04-12-26.');
    assert.equal(balanceOnly, null);

    const cardDue = parseTransactionText('HDFC Card statement generated. Total amount due is Rs.12,450.00');
    assert.equal(cardDue, null);

    const withAvlBalFirst = parseTransactionText(
      'Avl Bal Rs 45,000.00. Debit of Rs 399.00 at Swiggy on Card XX1234.'
    );
    assert.ok(withAvlBalFirst);
    assert.equal(withAvlBalFirst.amountMinor, 39900);

    const ocrReceipt = parseTransactionText(
      '[HERO_AMOUNT] ₹91\nTransaction Successful\n791\nPaid to SWIGGY\nUPI transaction ID 433912345678',
      { allowBareReceiptAmount: true }
    );
    assert.ok(ocrReceipt);
    assert.equal(ocrReceipt.type, 'expense');
    assert.equal(ocrReceipt.amountMinor, 9100);
    assert.equal(ocrReceipt.merchant, 'SWIGGY');

    const promoChair = parseTransactionText(
      'AX-WAKFTT-P Wakefit Office Chair prices just dropped to ₹14,699! Shop now.'
    );
    assert.equal(promoChair, null);

    const creditCardExpense = parseTransactionText(
      'Alert: HDFC Credit Card XX1234 spent Rs. 1,250.00 at Amazon'
    );
    assert.ok(creditCardExpense);
    assert.equal(creditCardExpense.type, 'expense');
    assert.equal(creditCardExpense.amountMinor, 125000);

    const batteryCharged = parseTransactionText('Phone fully charged 100%');
    assert.equal(batteryCharged, null);

    const chatDummyNumber = parseTransactionText('Sent 2 photos to Rahul on 12/05');
    assert.equal(chatDummyNumber, null);

    const deliveryAlert = parseTransactionText('Order shipped! Track your package worth ₹799');
    assert.equal(deliveryAlert, null);
  });

  it('parses bank credit alerts as income', () => {
    const parsed = parseTransactionText('Your A/c XX9012 is credited with INR 1,41,066.00 from Acme Corp Salary');
    assert.ok(parsed);
    assert.equal(parsed.type, 'income');
    assert.equal(parsed.amountMinor, 14106600);
  });

  it('matches categories and advances monthly dates safely', () => {
    const cats: Category[] = [
      { id: 'c0', name: 'Car', type: 'expense', icon: 'car-outline', color: '#546e7a', sortOrder: 0, updatedAt: '', deletedAt: null },
      { id: 'c1', name: 'Food', type: 'expense', icon: 'restaurant-outline', color: '#e53935', sortOrder: 1, updatedAt: '', deletedAt: null },
      { id: 'c2', name: 'Rent', type: 'expense', icon: 'home-outline', color: '#ef6c00', sortOrder: 2, updatedAt: '', deletedAt: null }
    ];
    assert.equal(matchCategoryForText('Swiggy Card payment', 'expense', cats)?.id, 'c1');
    assert.equal(matchCategoryForText('Monthly rent bill', 'expense', cats)?.id, 'c2');

    const next = advanceRecurringIsoDate('2026-01-31T09:00:00.000Z', 'monthly');
    assert.equal(next.slice(0, 7), '2026-02');
  });

  it('handles UPI receipt OCR layouts for both income and expense without promo interference', () => {
    const gpayPaidYou = parseTransactionText(
      [
        '[HERO_AMOUNT] ₹750',
        'Rahul Kumar paid you',
        '₹750',
        'Completed',
        '14 Dec 2026, 9:15 am',
        'To: HDFC Bank ****1234',
        'Google transaction ID CICAgK12345'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(gpayPaidYou);
    assert.equal(gpayPaidYou.type, 'income');
    assert.equal(gpayPaidYou.amountMinor, 75000);
    assert.equal(gpayPaidYou.merchant, 'Rahul Kumar');

    const gpayFromSender = parseTransactionText(
      [
        'From Kiran Patel',
        '1,250.50',
        'Completed',
        'To: SBI A/C XX9012',
        'UPI transaction ID 433998877665'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(gpayFromSender);
    assert.equal(gpayFromSender.type, 'income');
    assert.equal(gpayFromSender.amountMinor, 125050);
    assert.equal(gpayFromSender.merchant, 'Kiran Patel');

    const phonePeExpenseWithCashbackPromo = parseTransactionText(
      [
        'Transaction Successful',
        '14 Dec 2026 at 09:20 PM',
        'Paid to',
        'Raju Tea Stall',
        'Banking name : RAJU KUMAR',
        '₹ 45',
        'Debited from',
        'HDFC Bank XX6026',
        'Won ₹15 cashback on this payment',
        'Scratch card expires soon'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(phonePeExpenseWithCashbackPromo);
    assert.equal(phonePeExpenseWithCashbackPromo.type, 'expense');
    assert.equal(phonePeExpenseWithCashbackPromo.amountMinor, 4500);
    assert.equal(phonePeExpenseWithCashbackPromo.merchant, 'Raju Tea Stall');

    const paytmIncome = parseTransactionText(
      [
        'Money Received',
        '₹500',
        'From: Meera Nair',
        'Credited to Axis Bank XX4411',
        'UPI Ref No 987654321012'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(paytmIncome);
    assert.equal(paytmIncome.type, 'income');
    assert.equal(paytmIncome.amountMinor, 50000);
    assert.equal(paytmIncome.merchant, 'Meera Nair');

    const croppedBill = parseTransactionText(
      [
        'Zomato Order',
        'Subtotal ₹310.00',
        'Grand Total ₹348.50',
        'Paid'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(croppedBill);
    assert.equal(croppedBill.type, 'expense');
    assert.equal(croppedBill.amountMinor, 34850);

    const failedTransfer = parseTransactionText(
      'Transfer failed\n₹1,000\nTo: Amit',
      { allowBareReceiptAmount: true }
    );
    assert.equal(failedTransfer, null);

    const extractedTs = extractReceiptTimestampIso(
      'Transaction Successful\n11 Dec 2026, 8:45 pm\nPaid to Cafe',
      new Date('2026-12-14T10:00:00Z')
    );
    assert.ok(extractedTs);
    const parsedDt = new Date(extractedTs);
    assert.equal(parsedDt.getFullYear(), 2026);
    assert.equal(parsedDt.getMonth(), 11);
    assert.equal(parsedDt.getDate(), 11);
    assert.equal(parsedDt.getHours(), 20);
    assert.equal(parsedDt.getMinutes(), 45);
  });

  it('extracts accurate total, merchant, items, date, and account across Zepto, CRED, PhonePe, GPay, and Zomato screenshots', () => {
    const accounts = [
      {
        id: 'acc-hdfc',
        name: 'HDFC *6026',
        icon: 'business-outline',
        color: '#2563EB',
        initialBalanceMinor: 0,
        includeInTotal: true,
        sortOrder: 0,
        accountKind: 'bank' as const,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null
      },
      {
        id: 'acc-cc',
        name: 'Millennia Card 7716',
        icon: 'card-outline',
        color: '#7C3AED',
        initialBalanceMinor: 0,
        includeInTotal: true,
        sortOrder: 1,
        accountKind: 'credit_card' as const,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null
      }
    ];

    // 1. Zepto Order Bill Summary (with strikethrough fallback total + 5 bill items)
    const zeptoOcr = [
      'Order #KTNNSBEWM58886',
      'Delivered',
      'Arrived in 4 MINS',
      '4 items in order',
      'Tomato Local ₹19',
      '500 g • 1 unit',
      'Soham Housewares Cookie Cutter | Easy to Use ₹137',
      '12 pcs • 1 unit',
      'Nandini Standardized Fresh Milk | Pouch ₹32',
      '500 ml • 1 unit',
      'Organically Grown Onion ₹71',
      '500 g • 1 unit',
      'Bill Summary',
      'Item Total ₹259',
      'Delivery Fee FREE',
      'Handling Fee ₹13',
      'Total Bill ₹469 ₹272',
      'Review & Earn',
      'Order Again'
    ].join('\n');
    const zepto = parseTransactionText(zeptoOcr, { allowBareReceiptAmount: true });
    assert.ok(zepto);
    assert.equal(zepto.type, 'expense');
    assert.equal(zepto.amountMinor, 27200);
    assert.equal(zepto.merchant, 'Zepto');
    assert.equal(zepto.items?.length, 5);
    assert.equal(computeLineItemsTotalMinor(zepto.items!), 27200);

    // 2. CRED UPI receipt (ordinal date + short year + standalone merchant header)
    const credOcr = [
      'Zepto',
      '₹272 SUCCESSFUL',
      "06:20pm, 16th dec'26",
      'HDFC Bank',
      'XXXXXXXXXXX6026 UPI>',
      'Check balance',
      'CRED transaction ID',
      '1d6e39b3-269f-4bcc-8e5a-c25e707e1c30',
      'paid from UPI ID',
      '******9799@yescred'
    ].join('\n');
    const cred = parseTransactionText(credOcr, { allowBareReceiptAmount: true });
    assert.ok(cred);
    assert.equal(cred.type, 'expense');
    assert.equal(cred.amountMinor, 27200);
    assert.equal(cred.merchant, 'Zepto');
    assert.equal(matchAccountForText(credOcr, accounts)?.id, 'acc-hdfc');
    const credTs = extractReceiptTimestampIso(credOcr, new Date('2026-12-17T04:00:00Z'));
    assert.ok(credTs);
    const credDate = new Date(credTs);
    assert.equal(credDate.getFullYear(), 2026);
    assert.equal(credDate.getMonth(), 11);
    assert.equal(credDate.getDate(), 16);
    assert.equal(credDate.getHours(), 18);
    assert.equal(credDate.getMinutes(), 20);

    // 3. PhonePe receipt (inline ₹120 on merchant row + ₹10,000 fingerprint promo trap + XXXXXX6026)
    const phonePeOcr = [
      'Transaction Successful',
      '05:53 pm on 16 Dec 2026',
      'Paid to',
      'TAJA CAKE HOUSE ₹120',
      'ppr.03006.10012024.00331931@cnrb',
      'PhonePe Transaction ID',
      'T2612161753061133548743',
      'Debited from',
      'XXXXXX6026 ₹120',
      'UTR: 720199720418',
      'Pay securely with fingerprint',
      'Enjoy seamless and safer payments up to',
      '₹10,000.',
      'Activate Now'
    ].join('\n');
    const phonePe = parseTransactionText(phonePeOcr, { allowBareReceiptAmount: true });
    assert.ok(phonePe);
    assert.equal(phonePe.type, 'expense');
    assert.equal(phonePe.amountMinor, 12000);
    assert.equal(phonePe.merchant, 'TAJA CAKE HOUSE');
    assert.equal(matchAccountForText(phonePeOcr, accounts)?.id, 'acc-hdfc');

    // 4. Google Pay receipt
    const gpayOcr = [
      'To Zomato Media Private Limited',
      '₹438.74',
      'Zomato Payment',
      'Completed',
      '29 Nov 2026, 11:06 pm',
      'HDFC Bank 6026',
      'To: Zomato Media Private Limited',
      'From: SASIKUMAR KESAVAN (HDFC Bank)',
      'Google transaction ID',
      'CICAgPjnq5b8AQ'
    ].join('\n');
    const gpay = parseTransactionText(gpayOcr, { allowBareReceiptAmount: true });
    assert.ok(gpay);
    assert.equal(gpay.type, 'expense');
    assert.equal(gpay.amountMinor, 43874);
    assert.equal(cleanMerchantName(gpay.merchant), 'Zomato');
    assert.equal(matchAccountForText(gpayOcr, accounts)?.id, 'acc-hdfc');

    // 5. Zomato Order Details (restaurant merchant + 5 bill items + savings banner + card 7716)
    const zomatoOrderOcr = [
      'Order Details',
      'Order was delivered',
      'Meghana Foods',
      'Electronic City, Bangalore',
      'Order ID: #8941051237',
      '1 x Paneer Biryani ₹380',
      'Bill Summary',
      'Item total ₹380.00',
      'GST (govt. taxes) ₹22.45',
      'Restaurant packaging charges ₹15.00',
      'Delivery partner fee FREE',
      'Platform fee ₹14.99',
      'Gold subscription fee ₹30.00',
      'Paid ₹462.44',
      'You saved ₹42.00 on this order!',
      'Payment method',
      'Paid via: Card (XXXX XXXX 7716)'
    ].join('\n');
    const zomatoOrder = parseTransactionText(zomatoOrderOcr, { allowBareReceiptAmount: true });
    assert.ok(zomatoOrder);
    assert.equal(zomatoOrder.type, 'expense');
    assert.equal(zomatoOrder.amountMinor, 46244);
    assert.equal(zomatoOrder.merchant, 'Meghana Foods');
    assert.equal(zomatoOrder.items?.length, 5);
    assert.equal(zomatoOrder.items?.[0]?.title, 'Paneer Biryani');
    assert.equal(zomatoOrder.items?.[0]?.quantity, 1);
    assert.equal(computeLineItemsTotalMinor(zomatoOrder.items!), 46244);
    assert.equal(matchAccountForText(zomatoOrderOcr, accounts)?.id, 'acc-cc');

    // 6. Printed restaurant paper bill without ₹ symbols
    const paperBillOcr = [
      'SAGAR RATNA',
      'Tax Invoice',
      '2 x Masala Dosa 240.00',
      '1 x Filter Coffee 60.00',
      'CGST 7.50',
      'SGST 7.50',
      'Total 315.00'
    ].join('\n');
    const paperBill = parseTransactionText(paperBillOcr, { allowBareReceiptAmount: true });
    assert.ok(paperBill);
    assert.equal(paperBill.type, 'expense');
    assert.equal(paperBill.amountMinor, 31500);
    assert.equal(paperBill.merchant, 'SAGAR RATNA');
    assert.equal(paperBill.items?.length, 4);
    assert.equal(computeLineItemsTotalMinor(paperBill.items!), 31500);

    // 7. Paytm & Ride/Quick-Commerce variations
    const paytmPaidAt = parseTransactionText(
      [
        'Paid Successfully',
        '₹85',
        'Paid at BharatPe Merchant',
        'Sent from HDFC Bank XX6026'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(paytmPaidAt);
    assert.equal(paytmPaidAt.type, 'expense');
    assert.equal(paytmPaidAt.amountMinor, 8500);
    assert.equal(paytmPaidAt.merchant, 'BharatPe Merchant');
    assert.equal(matchAccountForText('Sent from HDFC Bank XX6026', accounts)?.id, 'acc-hdfc');

    const uberRide = parseTransactionText(
      [
        'Thank you for riding with Uber',
        'Subtotal ₹175.00',
        'Total Fare ₹185.50'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(uberRide);
    assert.equal(uberRide.type, 'expense');
    assert.equal(uberRide.amountMinor, 18550);
    assert.equal(uberRide.merchant, 'Uber');

    // 8. Real ML Kit Latin output where '₹' is dropped or misread (*, ?, F, missing symbol)
    const credDroppedRupee = parseTransactionText(
      [
        'Zepto',
        '272 SUCCESSFUL',
        "06:20pm, 16th dec'26",
        'HDFC Bank',
        'XXXXXXXXXXX6026 UPI>'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(credDroppedRupee);
    assert.equal(credDroppedRupee.amountMinor, 27200);
    assert.equal(credDroppedRupee.merchant, 'Zepto');

    const phonePeMisreadRupee = parseTransactionText(
      [
        'Transaction Successful',
        'Paid to',
        'TAJA CAKE HOUSE F120',
        'Debited from',
        'XXXXXX6026 *120'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(phonePeMisreadRupee);
    assert.equal(phonePeMisreadRupee.amountMinor, 12000);
    assert.equal(phonePeMisreadRupee.merchant, 'TAJA CAKE HOUSE');

    const gpayDroppedRupee = parseTransactionText(
      [
        'To Zomato Media Private Limited',
        'Zomato Payment',
        'Completed',
        'Payment of 438.74 completed'
      ].join('\n'),
      { allowBareReceiptAmount: true }
    );
    assert.ok(gpayDroppedRupee);
    assert.equal(gpayDroppedRupee.amountMinor, 43874);
  });

  it('matches exact duplicate receipts by reference/fingerprint while allowing re-capture after delete or distinct orders', () => {
    const firstOrder = parseTransactionText(
      [
        'Order #KTNNSBEWM58886',
        'Bill Summary',
        'Tomato Local ₹259',
        'Handling Fee ₹13',
        'Total Bill ₹272'
      ].join('\n'),
      { allowBareReceiptAmount: true, occurredAtIso: '2026-12-17T06:00:00Z' }
    );
    assert.ok(firstOrder);
    assert.equal(firstOrder.externalRef, 'KTNNSBEWM58886');
    assert.ok(firstOrder.captureFingerprint);

    // Saved transaction whose note was manually renamed by the user later
    const activeTx = {
      id: 'tx-zepto-1',
      type: firstOrder.type,
      amountMinor: firstOrder.amountMinor,
      accountId: 'acc-hdfc',
      toAccountId: null,
      categoryId: 'cat-groceries',
      note: 'Weekly Veggies (Renamed)',
      occurredAt: '2026-12-17T06:00:00Z',
      externalRef: firstOrder.externalRef,
      captureFingerprint: firstOrder.captureFingerprint,
      updatedAt: '2026-12-17T06:00:00Z',
      deletedAt: null
    };

    // 1. Re-scanning the exact same screenshot hours later catches the exact duplicate despite renamed note
    const rescanLater = parseTransactionText(
      [
        'Order #KTNNSBEWM58886',
        'Bill Summary',
        'Tomato Local ₹259',
        'Handling Fee ₹13',
        'Total Bill ₹272'
      ].join('\n'),
      { allowBareReceiptAmount: true, occurredAtIso: '2026-12-17T14:30:00Z' }
    );
    assert.ok(rescanLater);
    const dupActive = findExactDuplicateMatch(rescanLater, [activeTx], [], { skipLegacyHash: true });
    assert.ok(dupActive);
    assert.equal(dupActive.reason, 'reference');
    assert.equal(dupActive.transaction?.id, 'tx-zepto-1');

    // 2. Deleting that transaction allows immediate re-capture
    const deletedTx = { ...activeTx, deletedAt: '2026-12-17T15:00:00Z' };
    const afterDelete = findExactDuplicateMatch(rescanLater, [deletedTx], [], { skipLegacyHash: true });
    assert.equal(afterDelete, null);

    // 3. Another distinct order with the exact same ₹272 amount captures cleanly without false duplicate
    const secondOrder = parseTransactionText(
      [
        'Order #KTNNSBEWM99999',
        'Bill Summary',
        'Paneer ₹259',
        'Handling Fee ₹13',
        'Total Bill ₹272'
      ].join('\n'),
      { allowBareReceiptAmount: true, occurredAtIso: '2026-12-17T06:01:00Z' }
    );
    assert.ok(secondOrder);
    assert.equal(secondOrder.externalRef, 'KTNNSBEWM99999');
    const distinctCheck = findExactDuplicateMatch(secondOrder, [activeTx], [], { skipLegacyHash: true });
    assert.equal(distinctCheck, null);
  });
});

describe('split math & debt simplification', () => {
  it('allocates equal, weighted, and itemized shares with exact minor totals', () => {
    const eq = allocateEqualMinor(10000, ['me', 'alex', 'sam']);
    assert.deepEqual(
      eq.map((s) => s.owedMinor),
      [3334, 3333, 3333]
    );

    const wt = allocateByWeightsMinor(10000, [
      { memberId: 'me', weight: 2 },
      { memberId: 'alex', weight: 1 }
    ]);
    assert.equal(wt[0]!.owedMinor + wt[1]!.owedMinor, 10000);
    assert.equal(wt[0]!.owedMinor, 6667);

    // Pizza 600 shared by alex+sam, Drinks 300 by me+alex, Tax/fee 90 distributed pro-rata
    const itemShares = allocateItemizedMinor(
      99000,
      [
        { itemId: 'i1', title: 'Pizza', amountMinor: 60000, sharedByMemberIds: ['alex', 'sam'] },
        { itemId: 'i2', title: 'Drinks', amountMinor: 30000, sharedByMemberIds: ['me', 'alex'] }
      ],
      ['me', 'alex', 'sam']
    );
    const totalAllocated = itemShares.reduce((s, x) => s + x.owedMinor, 0);
    assert.equal(totalAllocated, 99000);
    const meShare = itemShares.find((x) => x.memberId === 'me')?.owedMinor;
    const alexShare = itemShares.find((x) => x.memberId === 'alex')?.owedMinor;
    const samShare = itemShares.find((x) => x.memberId === 'sam')?.owedMinor;
    assert.equal(meShare, 16500);
    assert.equal(alexShare, 49500);
    assert.equal(samShare, 33000);
  });

  it('computes pairwise balances and simplifies multi-member debts', () => {
    const expenses: SplitExpense[] = [
      {
        id: 'e1',
        groupId: 'g1',
        title: 'Hotel',
        totalMinor: 30000,
        splitMode: 'equal',
        payers: [{ memberId: 'me', paidMinor: 30000 }],
        shares: allocateEqualMinor(30000, ['me', 'alex', 'sam']),
        occurredAt: '2026-12-10T10:00:00.000Z',
        note: '',
        updatedAt: '2026-12-10T10:00:00.000Z',
        deletedAt: null
      },
      {
        id: 'e2',
        groupId: 'g1',
        title: 'Cab',
        totalMinor: 15000,
        splitMode: 'equal',
        payers: [{ memberId: 'alex', paidMinor: 15000 }],
        shares: allocateEqualMinor(15000, ['me', 'alex', 'sam']),
        occurredAt: '2026-12-10T12:00:00.000Z',
        note: '',
        updatedAt: '2026-12-10T12:00:00.000Z',
        deletedAt: null
      }
    ];

    // Total 450 across 3 = 150 each. Me paid 300 (+150), Alex paid 150 (0), Sam paid 0 (-150).
    const simplified = computeSimplifiedDebts(expenses);
    assert.equal(simplified.length, 1);
    assert.deepEqual(simplified[0], { fromMemberId: 'sam', toMemberId: 'me', amountMinor: 15000 });

    const pairwise = computePairwiseBalancesForSelf(expenses, 'me');
    const alexNet = pairwise.find((p) => p.memberId === 'alex')?.netMinor ?? 0;
    const samNet = pairwise.find((p) => p.memberId === 'sam')?.netMinor ?? 0;
    assert.equal(alexNet, 5000);
    assert.equal(samNet, 10000);
  });
});

describe('merchant clean name formatter & rule matching', () => {
  it('cleans messy UPI and bank statement strings into readable merchant names', () => {
    assert.equal(cleanMerchantName('UPI/43412/PAYTMQR28X/RAJU TEA'), 'Raju Tea');
    assert.equal(cleanMerchantName('UPI/DR/434512908/ZOMATO MEDIA PVT/HDFC/paytmqr'), 'Zomato');
    assert.equal(cleanMerchantName('AVENUE SUPERMARTS LTD MUMBAI'), 'DMart');
    assert.equal(cleanMerchantName('raju.tea@okaxis'), 'Raju Tea');
    assert.equal(cleanMerchantName('UBER INDIA PVT LTD (Auto-captured)'), 'Uber');
  });

  it('extracts durable learning patterns and matches most specific active rule', () => {
    assert.equal(extractLearnPattern('UPI/43412/PAYTMQR28X/RAJU TEA'), 'raju tea');
    const hdfcSms = [
      'Sent Rs.25.00',
      'From HDFC Bank A/C *6026',
      'To FATTOUSH RESTAURANT AND G',
      'On 11/12/26',
      'Ref 981900089904',
      'Not You?',
      'Call 18002586161/SMS BLOCK UPI to 7308080808'
    ].join('\n');
    const parsedHdfc = parseTransactionText(hdfcSms);
    assert.equal(parsedHdfc?.merchant, 'FATTOUSH RESTAURANT AND G');
    assert.equal(cleanMerchantName(parsedHdfc!.merchant), 'Fattoush Restaurant And G');
    assert.equal(extractLearnPattern(hdfcSms), 'fattoush restaurant and g');
    const rules: MerchantRule[] = [
      {
        id: 'r1',
        matchPattern: 'raju',
        cleanName: 'Raju General',
        categoryId: 'cat-other',
        accountId: null,
        hitCount: 1,
        isActive: true,
        updatedAt: '2026-12-10T00:00:00Z',
        deletedAt: null
      },
      {
        id: 'r2',
        matchPattern: 'raju tea',
        cleanName: 'Raju Chai',
        categoryId: 'cat-food',
        accountId: 'acc-hdfc',
        hitCount: 2,
        isActive: true,
        updatedAt: '2026-12-10T00:00:00Z',
        deletedAt: null
      }
    ];

    const matched = matchMerchantRule('UPI/43412/PAYTMQR28X/RAJU TEA', rules);
    assert.equal(matched?.id, 'r2');
    assert.equal(matched?.cleanName, 'Raju Chai');

    const spacedAndHyphenated = matchMerchantRule('Verified Business Truecaller\nPaid ₹30 To RAJU-TEA\nNot You? Call 18002586161', rules);
    assert.equal(spacedAndHyphenated?.id, 'r2');

    const truecallerParsed = parseTransactionText(
      'Verified by Truecaller HDFC Bank\nSent Rs.25.00\nFrom HDFC Bank A/C *6026\nTo FATTOUSH RESTAURANT AND G\nNot You? Call 18002586161/SMS BLOCK UPI to 7308080808'
    );
    assert.ok(truecallerParsed);
    assert.equal(truecallerParsed.amountMinor, 2500);
    assert.equal(truecallerParsed.merchant, 'FATTOUSH RESTAURANT AND G');
  });
});

describe('scheduled local auto-backup helpers', () => {
  it('computes daily, weekly, monthly, and off schedules plus retention bounds', () => {
    const now = new Date('2026-12-11T10:00:00.000Z');
    const threeDaysAgo = '2026-12-08T10:00:00.000Z';
    const eightDaysAgo = '2026-12-03T10:00:00.000Z';

    assert.equal(isAutoBackupDue('off', null, now), false);
    assert.equal(isAutoBackupDue('weekly', null, now), true);
    assert.equal(isAutoBackupDue('weekly', threeDaysAgo, now), false);
    assert.equal(isAutoBackupDue('weekly', eightDaysAgo, now), true);
    assert.equal(isAutoBackupDue('daily', threeDaysAgo, now), true);
    assert.equal(isAutoBackupDue('monthly', eightDaysAgo, now), false);

    const next = getNextAutoBackupDate('weekly', threeDaysAgo, now);
    assert.equal(next?.toISOString().slice(0, 10), '2026-12-15');

    assert.equal(clampBackupMaxCopies(undefined), 5);
    assert.equal(clampBackupMaxCopies(0), 1);
    assert.equal(clampBackupMaxCopies(99), 30);
    assert.equal(clampBackupMaxCopies(10), 10);
  });
});

describe('v1.0 -> v2.0 upgrade migration compatibility', () => {
  it('migrates legacy 4-digit passcode settings to native device lock and restores v1.0 backups cleanly', () => {
    const defaults: AppSettings = {
      currencyCode: 'INR',
      currencySymbol: '₹',
      currencyPosition: 'prefix',
      decimalPlaces: 2,
      themeMode: 'system',
      accentColor: '#1b6b46',
      firstDayOfMonth: 1,
      firstDayOfWeek: 1,
      passcodeHash: null,
      biometricEnabled: false,
      deviceLockEnabled: false,
      reminderEnabled: false,
      reminderTime: '20:00',
      lastSyncAt: null,
      autoBackupFrequency: 'weekly',
      autoBackupMaxCopies: 5,
      autoBackupFolderLabel: 'Documents/Fynvo Backups',
      lastAutoBackupAt: null
    };

    const migrated = migrateLegacySettings(
      { currencyCode: 'USD', currencySymbol: '$', passcodeHash: 'legacy-sha256-hash' },
      defaults
    );
    assert.equal(migrated.deviceLockEnabled, true);
    assert.equal(migrated.biometricEnabled, true);
    assert.equal(migrated.passcodeHash, null);
    assert.equal(migrated.autoBackupFrequency, 'weekly');
    assert.equal(migrated.autoBackupMaxCopies, 5);
    assert.equal(migrated.fontFamily, 'jakarta');
    assert.equal(migrated.fontScale, 'default');

    const withCustomFont = migrateLegacySettings(
      { ...defaults, fontFamily: 'inter', fontScale: 'comfortable' },
      defaults
    );
    assert.equal(withCustomFont.fontFamily, 'inter');
    assert.equal(withCustomFont.fontScale, 'comfortable');

    const withInvalidFont = migrateLegacySettings(
      {
        ...defaults,
        fontFamily: 'nonexistent' as unknown as AppSettings['fontFamily'],
        fontScale: 'huge' as unknown as AppSettings['fontScale']
      },
      defaults
    );
    assert.equal(withInvalidFont.fontFamily, 'jakarta');
    assert.equal(withInvalidFont.fontScale, 'default');

    const v1Backup: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-01T00:00:00.000Z',
      settings: {
        ...defaults,
        passcodeHash: 'legacy-hash',
        biometricEnabled: false,
        deviceLockEnabled: undefined
      },
      accounts: [
        {
          id: 'acc-1',
          name: 'Cash',
          icon: 'cash-outline',
          color: '#2e7d32',
          initialBalanceMinor: 50000,
          includeInTotal: true,
          sortOrder: 1,
          updatedAt: '2026-10-01T00:00:00.000Z',
          deletedAt: null
        }
      ],
      categories: [],
      transactions: [
        {
          id: 'tx-1',
          type: 'expense',
          amountMinor: 2500,
          accountId: 'acc-1',
          toAccountId: null,
          categoryId: null,
          note: 'Tea',
          occurredAt: '2026-10-01T10:00:00.000Z',
          updatedAt: '2026-10-01T10:00:00.000Z',
          deletedAt: null
        }
      ],
      budgets: []
    };

    const normalized = normalizeBackupPayloadForRestore(v1Backup, defaults);
    assert.equal(normalized.settings.deviceLockEnabled, true);
    assert.equal(normalized.splitMembers.length, 1);
    assert.equal(normalized.splitMembers[0]!.isSelf, true);
    assert.equal(normalized.splitGroups.length, 0);
    assert.equal(normalized.splitExpenses.length, 0);
    assert.equal(normalized.merchantRules.length, 0);
    assert.equal(normalized.goalPots.length, 0);
  });
});

describe('safe-to-spend & goal pots', () => {
  it('computes start-of-day daily allowance, reserves upcoming bills/goals, and tracks today remaining', () => {
    const now = new Date(2026, 11, 14, 15, 0, 0); // Dec 14, 2026 (18 days left incl. today)
    const rules: RecurringRule[] = [
      {
        id: 'rec-rent',
        type: 'expense',
        amountMinor: 1000000, // ₹10,000 due Dec 25
        accountId: 'acc-1',
        toAccountId: null,
        categoryId: 'cat-rent',
        note: 'Rent',
        frequency: 'monthly',
        nextRunAt: new Date(2026, 11, 25, 9, 0, 0).toISOString(),
        autoCreate: true,
        isActive: true,
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null
      }
    ];
    const pots: GoalPot[] = [
      {
        id: 'pot-trip',
        name: 'Goa Trip',
        icon: 'airplane-outline',
        color: '#0284c7',
        targetMinor: 2000000,
        savedMinor: 500000,
        monthlyAutoSaveMinor: 200000, // ₹2,000/month
        targetDate: '2027-06-01',
        linkedAccountId: null,
        isArchived: false,
        contributions: [],
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null
      }
    ];

    const upcoming = computeUpcomingRecurringExpenseMinor(rules, now);
    const goalReserve = computeActiveGoalMonthlyReserveMinor(pots);
    assert.equal(upcoming, 1000000);
    assert.equal(goalReserve, 200000);

    // Base ₹30,000 (₹3,000,000 paise) - ₹10,000 upcoming - ₹2,000 goal - ₹0 spent before today = ₹18,000 / 18 days = ₹1,000/day
    // Spent today ₹300 -> ₹700 left today!
    const summary = computeSafeToSpend({
      now,
      monthIncomeMinor: 5000000,
      monthExpenseMinor: 30000,
      todayExpenseMinor: 30000,
      totalBudgetedMinor: 3000000,
      upcomingRecurringExpensesMinor: upcoming,
      monthlyGoalReserveMinor: goalReserve,
      includeGoalReserve: true,
      includeRecurringBills: true
    });

    assert.equal(summary.source, 'budgets');
    assert.equal(summary.daysRemainingInCycle, 18);
    assert.equal(summary.dailyAllowanceMinor, 100000);
    assert.equal(summary.todayRemainingMinor, 70000);
    assert.equal(summary.status, 'on_track');

    const proj = computeGoalPotProjection(pots[0]!, now);
    assert.equal(proj.remainingMinor, 1500000);
    assert.equal(proj.isCompleted, false);
    assert.equal(proj.estimatedMonthsAtAutoSave, 8);
  });
});

describe('credit card billing cycles, utilization & self-transfer pairing', () => {
  it('separates billed vs unbilled spend across custom statement cycle dates and flags >30% utilization', () => {
    const now = new Date(2026, 11, 14, 12, 0, 0); // Dec 14, 2026
    const card: Account = {
      id: 'acc-cc',
      name: 'HDFC Regalia',
      icon: 'card-outline',
      color: '#1976d2',
      initialBalanceMinor: 0,
      includeInTotal: true,
      sortOrder: 2,
      accountKind: 'credit_card',
      creditLimitMinor: 10000000, // ₹1,00,000
      statementDay: 15,
      dueDay: 5,
      updatedAt: '2026-11-01T00:00:00Z',
      deletedAt: null
    };

    const bounds = getCreditCardCycleBounds(15, 5, now);
    assert.equal(bounds.currentCycleStart.getMonth(), 10); // Nov 16
    assert.equal(bounds.currentCycleStart.getDate(), 16);
    assert.equal(bounds.currentCycleEnd.getMonth(), 11); // Dec 15
    assert.equal(bounds.currentCycleEnd.getDate(), 15);
    assert.equal(bounds.nextDueDate.getMonth(), 11); // Dec 5

    const txs: Transaction[] = [
      {
        id: 't-prev',
        type: 'expense',
        amountMinor: 2500000, // ₹25,000 in prev cycle (Oct 20)
        accountId: 'acc-cc',
        toAccountId: null,
        categoryId: 'c1',
        note: 'Flight booking',
        occurredAt: new Date(2026, 9, 20, 10, 0, 0).toISOString(),
        updatedAt: '2026-10-20T10:00:00Z',
        deletedAt: null
      },
      {
        id: 't-curr',
        type: 'expense',
        amountMinor: 1000000, // ₹10,000 in current unbilled cycle (Dec 10)
        accountId: 'acc-cc',
        toAccountId: null,
        categoryId: 'c1',
        note: 'Dining',
        occurredAt: new Date(2026, 11, 10, 20, 0, 0).toISOString(),
        updatedAt: '2026-12-10T20:00:00Z',
        deletedAt: null
      }
    ];

    const balanceMinor = -3500000; // ₹35,000 owed total
    const summary = computeCreditCardSummary(card, balanceMinor, txs, now);
    assert.equal(summary.billedDueMinor, 2500000);
    assert.equal(summary.unbilledSpendMinor, 1000000);
    assert.equal(summary.availableCreditMinor, 6500000);
    assert.equal(summary.utilizationPercent, 35);
    assert.equal(summary.overThirtyPercent, true);
    assert.equal(summary.utilizationLevel, 'high');
    assert.equal(summary.isOverdue, true); // Dec 5 passed and ₹25k still unpaid

    // Pair HDFC Savings debit with CC credit within 30 mins
    const match = findSelfTransferCounterpart(
      {
        type: 'income',
        amountMinor: 2500000,
        accountId: 'acc-cc',
        occurredAtIso: '2026-12-14T10:15:00.000Z'
      },
      [
        {
          id: 'tx-bank-debit',
          type: 'expense',
          amountMinor: 2500000,
          accountId: 'acc-hdfc',
          toAccountId: null,
          categoryId: 'c-bill',
          note: 'CRED Card Bill',
          occurredAt: '2026-12-14T10:05:00.000Z',
          updatedAt: '2026-12-14T10:05:00.000Z',
          deletedAt: null
        }
      ]
    );
    assert.equal(match?.id, 'tx-bank-debit');
    assert.equal(isCardBillPaymentText('Paid HDFC Credit Card Bill via CRED'), true);
  });
});
