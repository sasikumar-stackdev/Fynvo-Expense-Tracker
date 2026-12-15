import {
  Account,
  CaptureConfidence,
  Category,
  RecurringFrequency,
  TransactionType
} from '../models/entities.js';
import { parseMajorToMinor } from './currency.js';

export interface ParsedTransactionDraft {
  type: TransactionType;
  amountMinor: number;
  merchant: string;
  accountHint: string | null;
  note: string;
  confidence: CaptureConfidence;
  dedupeHash: string;
}

const STRICT_IGNORE_PATTERNS: readonly RegExp[] = [
  /(?:^|\s)[A-Z]{2}-[A-Z0-9]{2,12}-P\b/,
  /\botp\b/i,
  /one[\s-]*time[\s-]*password/i,
  /verification[\s-]*code/i,
  /\bdo\s+not\s+share\b/i,
  /\brequest(?:ed)?\s+money\b/i,
  /\byou\s+requested\b/i,
  /\bcollect\s+request\b/i,
  /\bwill\s+be\s+debited\b/i,
  /\btotal\s+(?:amount\s+)?due\b/i,
  /\bminimum\s+(?:amount\s+)?due\b/i,
  /\bstatement\s+(?:is\s+)?generated\b/i,
  /\binsufficient\s+bal/i,
  /\b(?:transaction|payment|txn|transfer)\s+(?:has\s+)?(?:failed|declined|unsuccessful)\b/i,
  /\b(?:out\s+for\s+delivery|arriving\s+today|order\s+(?:shipped|dispatched|delivered)|track\s+(?:your\s+)?(?:package|order))\b/i,
  /\b(?:payment\s+reminder|pay\s+before|due\s+(?:on|today|tomorrow)|upcoming\s+(?:emi|bill|autopay)|mandate\s+(?:created|active)|autopay\s+(?:scheduled|paused))\b/i,
  /\b(?:battery\s+(?:charged|low|full)|fully\s+charged|\d+\s*%\s*charged|charging\s+\d+\s*%)\b/i,
  /\b(?:processing\s+payment|initiating\s+payment|\d+\s+(?:new|unread)\s+messages?)\b/i,
  /\b(?:price(?:s)?\s+(?:just\s+)?drop(?:ped)?|price(?:s)?\s+start(?:ing)?|shop\s+now|buy\s+now|order\s+now|grab\s+(?:it\s+)?now|apply\s+now|pre[\s-]*approved|win\s+up\s+to|earn\s+up\s+to|avail\s+(?:a\s+)?loan|flash\s+sale|limited\s+time\s+offer)\b/i
];

const EXPENSE_PATTERNS: readonly RegExp[] = [
  /\bdebited\b/i,
  /\bdebit\b/i,
  /\bspent\b/i,
  /\bpaid\b/i,
  /\bpaying\b/i,
  /\bsent\b/i,
  /\btransferred\b/i,
  /\bwithdrawn\b/i,
  /\bpurchase\b/i,
  /\bcharged\b/i,
  /\bdeducted\b/i,
  /\bpayment\s+(?:of|to|done)\b/i,
  /\bbill\s+payment\b/i,
  /\bauto-?debit\b/i
];

const INCOME_PATTERNS: readonly RegExp[] = [
  /\b(?:paid|sent|transferred)\s+you\b/i,
  /\breceived\s+from\b/i,
  /\b(?:money|payment|amount|funds?)\s+received\b/i,
  /\breceived\s+successfully\b/i,
  /\bcredited\b/i,
  /\bcredit\b/i,
  /\breceived\b/i,
  /\bdeposited\b/i,
  /\brefund(?:ed)?\b/i,
  /\bcashback\b/i,
  /\bsalary\b/i
];

const INCOME_PAID_YOU_REGEX = /\b(?:paid|sent|transferred)\s+you\b/i;

const PROMO_CASHBACK_NOISE_REGEX =
  /\b(?:offer\s*:|get(?:\s+up\s+to)?|earn(?:\s+up\s+to)?|win|won|avail|unlock|scratch(?:\s*(?:&|and)\s*win)?)\b[^.\n]*?\b(?:cashback|reward|voucher|coupon)[^.\n]*/gi;

const RECEIPT_NOISE_LINE_REGEX =
  /\b(?:get(?:\s+up\s+to)?|earn(?:\s+up\s+to)?|win|won|avail|unlock|scratch(?:\s*(?:&|and)\s*win)?)\b.*\b(?:cashback|reward|voucher|coupon|offer)\b|\b(?:cashback|reward)\s+(?:up\s+to|worth|pending|eligible)\b|\b(?:have\s+an\s+issue|need\s+help|contact\s+support|powered\s+by|verified\s+merchant|share\s+receipt|download\s+receipt|split\s+(?:expense|bill)|repeat\s+payment|pay\s+again|view\s+(?:history|details)|check\s+balance)\b/i;

const AMOUNT_REGEX =
  /(?:₹|\brs\.?|\binr\.?)\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?|0\.[0-9]{1,2})|([1-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:rs\.?|inr\.?)(?!\w)/i;

const LABELED_RECEIPT_TOTAL_REGEX =
  /\b(?:grand\s+total|total\s+paid|amount\s+paid|net\s+payable|paid\s+amount|total\s+amount|total)\s*[:\-]?\s*(?:₹|\brs\.?|\binr\.?)?\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?|0\.[0-9]{1,2})/i;

const VERB_AMOUNT_REGEX =
  /\b(?:debited|credited|paid|spent|withdrawn|deducted|received|sent)\s+(?:by|of|for|amt)?\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?)(?!\s*(?:%|gb|mb|kb|tb|items?|days?|hrs?|min|sec|msgs?|messages?|photos?|files?|km|x|\/|:|am|pm|st|nd|rd|th)\b)\b/i;

const MERCHANT_PATTERNS: readonly RegExp[] = [
  /(?:paid\s+to|sent\s+to|trf\s+to|to)\s+([A-Za-z0-9@._&\-\s]{2,40}?)(?=\s+(?:via|using|from|on|for|ref|refno|upi|a\/c|acct|avl|\.)|$)/i,
  /(?:at|merchant)\s+([A-Za-z0-9@._&\-\s]{2,40}?)(?=\s+(?:via|using|from|on|for|ref|refno|upi|a\/c|acct|avl|\.)|$)/i,
  /(?:info\s*:?\s*(?:upi|imps|neft)\/(?:[0-9]+\/)?([A-Za-z0-9@._&\-\s]{2,40}?)(?=\/|$))/i,
  /(?:from)\s+([A-Za-z0-9@._&\-\s]{2,40}?)(?=\s+(?:via|using|into|on|for|ref|refno|upi|a\/c|acct|avl|\.)|$)/i,
  /vpa\s+([A-Za-z0-9._-]+@[A-Za-z0-9]+)/i
];

const BALANCE_SEGMENT_REGEX =
  /\b(?:avl\.?|available|curr\.?|closing|clear)\s+(?:bal(?:ance)?|lmt|limit)[^.]*/gi;

const NOISE_NUMBER_SEGMENT_REGEX =
  /(?:\b(?:upi\s*ref|ref\.?\s*(?:no|id|#)?|utr|rrn|txn\s*(?:id|no|#)?|order\s*(?:id|no|#)?|invoice\s*(?:no|#)?|card\s*(?:ending|no)|a\/c|acct|upi\s*id)\s*[:#-]?\s*[a-z0-9*x@.-]{3,}|\b\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}\b|\b\d{1,3}(?:\.\d+)?\s*%)/gi;

const CARD_OR_LIMIT_LABEL_REGEX = /\b(?:credit|debit)\s+(?:card|limit|score)\b/gi;

const NOTIFICATION_WRAPPER_NOISE_REGEX =
  /\b(?:verified\s+(?:business|merchant|caller)|verified\s+by\s+truecaller|spam\s+protection|not\s+you\?\s*call[^.\n]*|sms\s+block\s+upi[^.\n]*|call\s+1800[\d-]+[^.\n]*)\b/gi;

const ACCOUNT_HINT_REGEX =
  /(?:a\/c|acct|account|card|xx)\s*(?:no\.?)?\s*[:#-]?\s*([x*\d]{2,8}|\b(?:hdfc|sbi|icici|axis|rbl|kotak|salary_acc)\b)/i;

const RECEIPT_BANK_OR_NOISE_NAME_REGEX =
  /^(?:bank|a\/c|acct|x+\d+|xxxx|\*+\d+|your|account|card|upi|truecaller|messages?|sms\s*organizer|verified\s*(?:business|merchant|caller)|completed|successful|transaction\s*successful|payment\s*successful|paid\s*successfully|paid|received|from|to|banking\s*name|block\s*upi|hdfc\s*bank|state\s*bank(?:\s+of\s+india)?|sbi|icici\s*bank|axis\s*bank|kotak(?:\s+mahindra)?\s*bank)$/i;

export function computeDedupeHash(
  type: TransactionType,
  amountMinor: number,
  merchantOrNote: string,
  occurredAtIso: string
): string {
  const ts = new Date(occurredAtIso).getTime();
  const tenMinBucket = Number.isFinite(ts) ? Math.floor(ts / (10 * 60 * 1000)) : 0;
  const normalized = merchantOrNote.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  const key = `${type}|${amountMinor}|${tenMinBucket}|${normalized}`;

  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const RECEIPT_SUCCESS_PATTERNS: readonly RegExp[] = [
  /\bpaid\s+successfully\b/i,
  /\bpayment\s+successful\b/i,
  /\btransaction\s+successful\b/i,
  /\btransfer\s+successful\b/i,
  /\brecharge\s+successful\b/i,
  /\bcompleted\b/i
];

const RECEIPT_CONTEXT_CUE_REGEX =
  /\b(?:upi|utr|rrn|transaction|txn|successful|completed|paid|received|deposited|credited|debited|total|grand\s+total|amount|bill|gst|merchant|banking\s+name|paid\s+to|sent\s+to|received\s+from|gpay|google\s+pay|phonepe|paytm|bhim|cred)\b/i;

function normalizeOcrNumberText(input: string): string {
  return input
    .replace(/(\d)\s*([,.])\s*(\d)/g, '$1$2$3')
    .replace(/([₹])\s+([0-9])/g, '$1$2');
}

function isReceiptBankAccountLine(line: string): boolean {
  return /\b(?:bank|a\/c|acct|account|\*{2,}|xx+\d{2,}|ending\s+\d{4})\b/i.test(line);
}

function sanitizeReceiptCandidateName(raw: string): string {
  const cleaned = raw
    .replace(/^[:\-\s]+/, '')
    .replace(/\b(?:verified\s+merchant|banking\s+name|upi\s*id|completed)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2 || cleaned.length > 48) return '';
  if (/^\d{7,}$/.test(cleaned.replace(/\s+/g, ''))) return '';
  if (/^\+?\d[\d\s-]{8,}$/.test(cleaned)) return '';
  if (RECEIPT_BANK_OR_NOISE_NAME_REGEX.test(cleaned)) return '';
  return cleaned;
}

function extractReceiptMerchant(lines: string[], type: TransactionType): string {
  const filteredLines = lines.filter(
    (l) => !/^\[HERO_AMOUNT\]/i.test(l) && !RECEIPT_NOISE_LINE_REGEX.test(l)
  );

  // 1. Banking name label ("Banking name : RAJU TEA" or next line)
  let bankingNameFallback = '';
  for (let i = 0; i < filteredLines.length; i += 1) {
    const line = filteredLines[i]!;
    const inlineBankName = line.match(/\bbanking\s*name\s*[:\-]?\s*(.+)$/i);
    if (inlineBankName?.[1]) {
      const cand = sanitizeReceiptCandidateName(inlineBankName[1]);
      if (cand) bankingNameFallback = cand;
    } else if (/^banking\s*name\s*[:\-]?$/i.test(line) && filteredLines[i + 1]) {
      const cand = sanitizeReceiptCandidateName(filteredLines[i + 1]!);
      if (cand) bankingNameFallback = cand;
    }
  }

  // 2. Direction-aware header lines (handles both "Paid to Swiggy" and "Paid to\nSwiggy")
  const primaryLabelRegex =
    type === 'income'
      ? /^(?:received\s+from|from)\s*[:\-]?\s*(.*)$/i
      : /^(?:paid\s+to|sent\s+to|paying|transferred\s+to|trf\s+to|to)\s*[:\-]?\s*(.*)$/i;
  const secondaryLabelRegex =
    type === 'income'
      ? /^(?:paid\s+by|sent\s+by)\s*[:\-]?\s*(.*)$/i
      : /^(?:merchant|at)\s*[:\-]?\s*(.*)$/i;

  for (const labelRx of [primaryLabelRegex, secondaryLabelRegex]) {
    for (let i = 0; i < filteredLines.length; i += 1) {
      const line = filteredLines[i]!;
      if (type === 'income' && /^from\s*[:\-]/i.test(line) && isReceiptBankAccountLine(line)) {
        continue;
      }
      if (type === 'expense' && /^to\s*[:\-]/i.test(line) && isReceiptBankAccountLine(line)) {
        continue;
      }

      const paidYou = line.match(/^([A-Za-z0-9 .&_-]{2,40}?)\s+(?:paid|sent|transferred)\s+you\b/i);
      if (paidYou?.[1]) {
        const cand = sanitizeReceiptCandidateName(paidYou[1]);
        if (cand) return cand;
      }

      const youPaid = line.match(/^you\s+paid\s+(.+)$/i);
      if (youPaid?.[1]) {
        const cand = sanitizeReceiptCandidateName(youPaid[1]);
        if (cand) return cand;
      }

      const m = line.match(labelRx);
      if (!m) continue;

      const inlineVal = m[1]?.trim() ?? '';
      if (inlineVal) {
        const cand = sanitizeReceiptCandidateName(inlineVal);
        if (cand && !isReceiptBankAccountLine(cand)) return cand;
      } else if (filteredLines[i + 1]) {
        const nextVal = filteredLines[i + 1]!;
        if (!/^[₹?\d.,\s]+$/.test(nextVal) && !isReceiptBankAccountLine(nextVal)) {
          const cand = sanitizeReceiptCandidateName(nextVal);
          if (cand) return cand;
        }
      }
    }
  }

  return bankingNameFallback;
}

function resolveReceiptAndAlertType(
  textForVerbs: string,
  receiptLines: string[],
  isReceiptMode: boolean
): { type: TransactionType; confidence: CaptureConfidence; matchedSignal: boolean } {
  // Neutralify "Paid/Sent/Transferred you" so "paid"/"sent" doesn't also trigger EXPENSE_PATTERNS
  const verbHaystack = textForVerbs.replace(INCOME_PAID_YOU_REGEX, ' received_from_user ');

  const isExplicitExpenseVerb = EXPENSE_PATTERNS.some((rx) => rx.test(verbHaystack));
  const isPaidSuccessReceipt = /\bpaid\s+successfully\b/i.test(verbHaystack);
  const isNeutralSuccessReceipt = RECEIPT_SUCCESS_PATTERNS.some((rx) => rx.test(verbHaystack));
  const isIncomeVerb = INCOME_PATTERNS.some((rx) => rx.test(verbHaystack));

  // Receipt-specific layout direction cues (GPay/PhonePe/Paytm incoming vs outgoing)
  let receiptLayoutIncome = false;
  let receiptLayoutExpense = false;
  if (isReceiptMode) {
    const hasFromPerson = receiptLines.some(
      (l) => /^from\b/i.test(l) && !isReceiptBankAccountLine(l) && !/\bfrom\s+balance\b/i.test(l)
    );
    const hasToSelfBank = receiptLines.some(
      (l) => /^(?:to|deposited\s+to|credited\s+to)\s*[:\-]?/i.test(l) && isReceiptBankAccountLine(l)
    );
    const hasToRecipient = receiptLines.some(
      (l) => /^(?:paid\s+to|sent\s+to|paying|to\s+[A-Za-z])/i.test(l) && !isReceiptBankAccountLine(l)
    );
    const hasFromSelfBank = receiptLines.some(
      (l) => /^(?:from|debited\s+from)\s*[:\-]?/i.test(l) && isReceiptBankAccountLine(l)
    );

    if ((hasFromPerson && hasToSelfBank) || (hasToSelfBank && !hasToRecipient)) {
      receiptLayoutIncome = true;
    }
    if ((hasToRecipient && hasFromSelfBank) || (hasFromSelfBank && !hasFromPerson)) {
      receiptLayoutExpense = true;
    }
  }

  const isIncome = isIncomeVerb || receiptLayoutIncome;
  const isExpense = isExplicitExpenseVerb || isPaidSuccessReceipt || receiptLayoutExpense;

  if (!isIncome && !isExpense && !isNeutralSuccessReceipt) {
    return { type: 'expense', confidence: 'low', matchedSignal: false };
  }

  if (isIncome && !isExpense) {
    return { type: 'income', confidence: 'high', matchedSignal: true };
  }
  if (isExpense && !isIncome) {
    return { type: 'expense', confidence: 'high', matchedSignal: true };
  }
  if (isIncome && isExpense) {
    if (INCOME_PAID_YOU_REGEX.test(textForVerbs) || /\b(?:received\s+from|money\s+received|payment\s+received)\b/i.test(verbHaystack)) {
      return { type: 'income', confidence: 'high', matchedSignal: true };
    }
    if (receiptLayoutIncome && !receiptLayoutExpense) {
      return { type: 'income', confidence: 'medium', matchedSignal: true };
    }
    if (receiptLayoutExpense && !receiptLayoutIncome) {
      return { type: 'expense', confidence: 'medium', matchedSignal: true };
    }
    const expIdx = verbHaystack.search(/\b(debited|paid|paying|spent|sent|transferred|withdrawn|deducted)\b/i);
    const incIdx = verbHaystack.search(/\b(credited|received|deposited|refund|salary)\b/i);
    const resolved: TransactionType = incIdx !== -1 && (expIdx === -1 || incIdx < expIdx) ? 'income' : 'expense';
    return { type: resolved, confidence: 'medium', matchedSignal: true };
  }

  // Only neutral receipt success ("Transaction Successful" / "Completed") without explicit income cues -> expense
  return { type: 'expense', confidence: 'medium', matchedSignal: true };
}

export function extractReceiptTimestampIso(rawText: string, now = new Date()): string | null {
  const clean = rawText.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const months: Record<string, number> = {
    jan: 0, january: 0,
    feb: 1, february: 1,
    mar: 2, march: 2,
    apr: 3, april: 3,
    may: 4,
    jun: 5, june: 5,
    jul: 6, july: 6,
    aug: 7, august: 7,
    sep: 8, sept: 8, september: 8,
    oct: 9, october: 9,
    nov: 10, november: 10,
    dec: 11, december: 11
  };

  let year: number | null = null;
  let monthIndex: number | null = null;
  let day: number | null = null;

  const dmyNamed = clean.match(/\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*,?\s*(20[2-3]\d)\b/i);
  const mdyNamed = clean.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\s*,?\s*(20[2-3]\d)\b/i);
  const numericDmy = clean.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20[2-3]\d|\d{2})\b/);

  if (dmyNamed) {
    day = Number(dmyNamed[1]);
    monthIndex = months[dmyNamed[2]!.toLowerCase()] ?? null;
    year = Number(dmyNamed[3]);
  } else if (mdyNamed) {
    monthIndex = months[mdyNamed[1]!.toLowerCase()] ?? null;
    day = Number(mdyNamed[2]);
    year = Number(mdyNamed[3]);
  } else if (numericDmy) {
    day = Number(numericDmy[1]);
    monthIndex = Number(numericDmy[2]) - 1;
    const rawYear = Number(numericDmy[3]);
    year = rawYear < 100 ? 2000 + rawYear : rawYear;
  }

  if (year === null || monthIndex === null || day === null) return null;
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;

  let hour = now.getHours();
  let minute = now.getMinutes();
  const timeMatch = clean.match(/\b(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/i);
  if (timeMatch) {
    const rawH = Number(timeMatch[1]);
    const rawM = Number(timeMatch[2]);
    const meridiem = timeMatch[3]?.toLowerCase();
    if (rawM >= 0 && rawM <= 59 && rawH >= 0 && rawH <= 23) {
      if (meridiem === 'pm' && rawH < 12) hour = rawH + 12;
      else if (meridiem === 'am' && rawH === 12) hour = 0;
      else if (!meridiem || rawH <= 12) hour = rawH;
      minute = rawM;
    }
  }

  const parsed = new Date(year, monthIndex, day, hour, minute, 0, 0);
  if (Number.isNaN(parsed.getTime()) || parsed.getMonth() !== monthIndex) return null;
  // Ignore implausible future dates (> 24h ahead of device clock)
  if (parsed.getTime() - now.getTime() > 24 * 60 * 60 * 1000) return null;
  return parsed.toISOString();
}

export function parseTransactionText(
  rawText: string,
  options: { decimalPlaces?: number; occurredAtIso?: string; allowBareReceiptAmount?: boolean } = {}
): ParsedTransactionDraft | null {
  const isReceiptMode = Boolean(options.allowBareReceiptAmount);
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => normalizeOcrNumberText(l.trim()))
    .filter(Boolean);
  const lines = isReceiptMode
    ? rawLines.filter((l) => /^\[HERO_AMOUNT\]/i.test(l) || !RECEIPT_NOISE_LINE_REGEX.test(l))
    : rawLines;
  const effectiveRawText = isReceiptMode ? lines.join('\n') : normalizeOcrNumberText(rawText);
  const text = effectiveRawText.replace(/\s+/g, ' ').trim();
  if (!text) return null;

  for (const ignore of STRICT_IGNORE_PATTERNS) {
    if (ignore.test(text)) {
      return null;
    }
  }

  // Mask "Credit Card" / "Debit Card" labels and promo cashback footers before matching expense vs income verbs.
  const textForVerbs = text
    .replace(CARD_OR_LIMIT_LABEL_REGEX, ' ')
    .replace(PROMO_CASHBACK_NOISE_REGEX, ' ');

  const direction = resolveReceiptAndAlertType(textForVerbs, lines, isReceiptMode);
  const hasReceiptContextCue = isReceiptMode && RECEIPT_CONTEXT_CUE_REGEX.test(text);

  if (!direction.matchedSignal && !hasReceiptContextCue) {
    return null;
  }

  const heroMatch = effectiveRawText.match(/\[HERO_AMOUNT\]\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  const textWithoutHeroTag = text.replace(/\[HERO_AMOUNT\]\s*[^\s]+/gi, ' ').trim();
  const textForAmount = textWithoutHeroTag
    .replace(PROMO_CASHBACK_NOISE_REGEX, ' ')
    .replace(BALANCE_SEGMENT_REGEX, ' ')
    .replace(NOISE_NUMBER_SEGMENT_REGEX, ' ')
    .trim();

  const labeledReceiptMatch = isReceiptMode ? textForAmount.match(LABELED_RECEIPT_TOTAL_REGEX) : null;
  const currencyMatch =
    textForAmount.match(AMOUNT_REGEX) ??
    textWithoutHeroTag
      .replace(PROMO_CASHBACK_NOISE_REGEX, ' ')
      .replace(BALANCE_SEGMENT_REGEX, ' ')
      .match(AMOUNT_REGEX);
  const verbMatch = currencyMatch || labeledReceiptMatch ? null : textForAmount.match(VERB_AMOUNT_REGEX);
  let verbAmount = verbMatch?.[1];
  if (verbAmount && !verbAmount.includes('.') && !verbAmount.includes(',') && verbAmount.length >= 6) {
    verbAmount = undefined;
  }
  let rawAmount =
    heroMatch?.[1] ??
    (isReceiptMode ? labeledReceiptMatch?.[1] : undefined) ??
    currencyMatch?.[1] ??
    currencyMatch?.[2] ??
    verbAmount;

  if (!rawAmount && isReceiptMode) {
    for (const line of lines) {
      if (/^\[HERO_AMOUNT\]/i.test(line)) continue;
      // Match standalone receipt amount lines (allowing OCR symbols like ?/R/F/T/Z misread for ₹)
      const m = line.match(/^(?:[₹?RFTZ§]\s*)?([1-9][0-9,]{0,6}(?:\.[0-9]{1,2})?)$/i);
      if (!m?.[1]) continue;
      const numeric = Number.parseFloat(m[1].replace(/,/g, ''));
      if (!Number.isFinite(numeric) || numeric <= 0) continue;
      if (Number.isInteger(numeric) && numeric >= 2020 && numeric <= 2035) continue;
      rawAmount = m[1];
      break;
    }
  }
  if (!rawAmount) return null;

  const decimalPlaces = options.decimalPlaces ?? 2;
  const amountMinor = parseMajorToMinor(rawAmount, decimalPlaces);
  if (amountMinor <= 0 || amountMinor >= 10_000_000 * Math.pow(10, decimalPlaces)) return null;

  // Require an explicit debit/credit/receipt signal so promotional alerts never false-capture
  if (!direction.matchedSignal && !(isReceiptMode && (heroMatch?.[1] || currencyMatch || labeledReceiptMatch))) {
    return null;
  }

  const type = direction.type;
  const confidence = direction.confidence;

  const cleanedForMerchant = text
    .replace(/\[HERO_AMOUNT\]\s*[^\s]+/gi, ' ')
    .replace(NOTIFICATION_WRAPPER_NOISE_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let merchant = isReceiptMode ? extractReceiptMerchant(lines, type) : '';
  if (!merchant) {
    for (const rx of MERCHANT_PATTERNS) {
      const m = cleanedForMerchant.match(rx);
      if (m?.[1]) {
        const cand = m[1].trim();
        if (
          cand.length >= 2 &&
          !RECEIPT_BANK_OR_NOISE_NAME_REGEX.test(cand) &&
          !isReceiptBankAccountLine(cand) &&
          !/^\d{1,2}:\d{2}(?:\s*(?:am|pm))?$/i.test(cand) &&
          !/^(?:call\s+)?1?800[\d-]+/i.test(cand)
        ) {
          merchant = cand;
          break;
        }
      }
    }
  }

  const accountMatch = cleanedForMerchant.match(ACCOUNT_HINT_REGEX);
  const accountHint = accountMatch?.[1]?.trim() ?? null;
  const occurredAtIso = options.occurredAtIso ?? new Date().toISOString();
  const note = merchant ? `${merchant} (Auto-captured)` : cleanedForMerchant.slice(0, 80);

  return {
    type,
    amountMinor,
    merchant,
    accountHint,
    note,
    confidence,
    dedupeHash: computeDedupeHash(type, amountMinor, merchant || text, occurredAtIso)
  };
}

const DEFAULT_KEYWORD_RULES: ReadonlyArray<{ keywords: string[]; categoryNames: string[]; type: 'expense' | 'income' }> = [
  { keywords: ['coffee', 'tea', 'starbucks', 'cafe', 'chai'], categoryNames: ['coffee_', 'Food'], type: 'expense' },
  { keywords: ['swiggy', 'zomato', 'restaurant', 'pizza', 'burger', 'lunch', 'dinner', 'breakfast', 'biryani'], categoryNames: ['Food'], type: 'expense' },
  { keywords: ['blinkit', 'zepto', 'instamart', 'bigbasket', 'online_groceries'], categoryNames: ['online_groceries', 'Groceries'], type: 'expense' },
  { keywords: ['grocery', 'groceries', 'veggies', 'vegetable', 'milk', 'dmart', 'reliance smart', 'supermarket'], categoryNames: ['Groceries', 'Shopping'], type: 'expense' },
  { keywords: ['rbl', 'credit card', 'cc bill', 'hdfc_upi credit', 'swipe_card', 'card bill'], categoryNames: ['Credit_card_bill', 'Bills'], type: 'expense' },
  { keywords: ['rent', 'landlord'], categoryNames: ['Rent', 'Home'], type: 'expense' },
  { keywords: ['maintenance', 'maintaience', 'society'], categoryNames: ['Maintaience_payment', 'Home', 'Bills'], type: 'expense' },
  { keywords: ['loan', 'emi', 'repayment'], categoryNames: ['loan_repayment', 'Bills'], type: 'expense' },
  { keywords: ['chit', 'chit fund'], categoryNames: ['chit_fund', 'Bills'], type: 'expense' },
  { keywords: ['uber', 'ola', 'rapido', 'metro', 'bus', 'train', 'irctc', 'auto'], categoryNames: ['Transportation'], type: 'expense' },
  { keywords: ['petrol', 'diesel', 'fuel', 'shell', 'hpcl', 'bpcl', 'fastag', 'car'], categoryNames: ['Car', 'Transportation'], type: 'expense' },
  { keywords: ['electricity', 'bescom', 'water', 'gas', 'broadband', 'wifi', 'jio', 'airtel', 'recharge', 'bill'], categoryNames: ['Bills', 'Telephone'], type: 'expense' },
  { keywords: ['pharmacy', 'apollo', 'hospital', 'clinic', 'doctor', 'medical', 'health'], categoryNames: ['Health'], type: 'expense' },
  { keywords: ['amazon', 'flipkart', 'myntra', 'shopping', 'mall'], categoryNames: ['Shopping'], type: 'expense' },
  { keywords: ['movie', 'netflix', 'spotify', 'prime', 'bookmyshow', 'hotstar'], categoryNames: ['Entertainment'], type: 'expense' },
  { keywords: ['salary', 'payroll', 'stipend'], categoryNames: ['Salary'], type: 'income' },
  { keywords: ['refund', 'reversal'], categoryNames: ['Refunds'], type: 'income' },
  { keywords: ['cashback', 'reward', 'coupon'], categoryNames: ['Coupons', 'Awards'], type: 'income' },
  { keywords: ['rent received', 'rental'], categoryNames: ['Rental'], type: 'income' }
];

function containsWordOrPhrase(haystack: string, phrase: string): boolean {
  const trimmed = phrase.trim();
  if (!trimmed) return false;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(haystack);
}

export function matchCategoryForText(
  text: string,
  type: TransactionType,
  categories: readonly Category[]
): Category | null {
  if (type === 'transfer') return null;
  const targetType = type === 'income' ? 'income' : 'expense';
  const typedCategories = categories.filter((c) => !c.deletedAt && c.type === targetType);
  if (typedCategories.length === 0) return null;

  const lower = text.toLowerCase();

  // 1. Direct whole-word/phrase match against user category names (longest name first)
  const sortedByLen = [...typedCategories].sort((a, b) => b.name.length - a.name.length);
  for (const cat of sortedByLen) {
    const clean = cat.name.toLowerCase().replace(/[_-]+/g, ' ').trim();
    if (containsWordOrPhrase(lower, cat.name) || (clean.length >= 3 && containsWordOrPhrase(lower, clean))) {
      return cat;
    }
  }

  // 2. Whole-word keyword rule lookup
  for (const rule of DEFAULT_KEYWORD_RULES) {
    if (rule.type !== targetType) continue;
    if (!rule.keywords.some((kw) => containsWordOrPhrase(lower, kw))) continue;

    for (const candidateName of rule.categoryNames) {
      const found = typedCategories.find((c) => c.name.toLowerCase() === candidateName.toLowerCase());
      if (found) return found;
    }
  }

  return typedCategories[0] ?? null;
}

export function matchAccountForText(
  text: string,
  accounts: readonly Account[],
  fallbackAccountId?: string | null
): Account | null {
  const active = accounts.filter((a) => !a.deletedAt);
  if (active.length === 0) return null;

  const lower = text.toLowerCase();
  for (const acc of active) {
    const clean = acc.name.toLowerCase().replace(/[_-]+/g, ' ').trim();
    if (lower.includes(acc.name.toLowerCase()) || (clean.length >= 3 && lower.includes(clean))) {
      return acc;
    }
  }

  if (fallbackAccountId) {
    const fallback = active.find((a) => a.id === fallbackAccountId);
    if (fallback) return fallback;
  }

  return active[0] ?? null;
}

export function advanceRecurringIsoDate(isoDate: string, frequency: RecurringFrequency): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString();
  }

  const next = new Date(date);
  switch (frequency) {
    case 'daily':
      next.setDate(next.getDate() + 1);
      break;
    case 'weekly':
      next.setDate(next.getDate() + 7);
      break;
    case 'monthly': {
      const targetDay = next.getDate();
      next.setDate(1);
      next.setMonth(next.getMonth() + 1);
      const lastDayOfMonth = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      next.setDate(Math.min(targetDay, lastDayOfMonth));
      break;
    }
    case 'yearly':
      next.setFullYear(next.getFullYear() + 1);
      break;
  }
  return next.toISOString();
}
