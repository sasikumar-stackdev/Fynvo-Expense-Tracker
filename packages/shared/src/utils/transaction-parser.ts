import {
  Account,
  CaptureConfidence,
  CapturedDraft,
  Category,
  RecurringFrequency,
  Transaction,
  TransactionLineItem,
  TransactionType
} from '../models/entities.js';
import { computeLineItemsTotalMinor, parseMajorToMinor } from './currency.js';

export interface ParsedTransactionDraft {
  type: TransactionType;
  amountMinor: number;
  merchant: string;
  accountHint: string | null;
  note: string;
  confidence: CaptureConfidence;
  dedupeHash: string;
  externalRef?: string | null;
  captureFingerprint?: string;
  items?: TransactionLineItem[];
}

export interface DuplicateMatchResult {
  reason: 'reference' | 'fingerprint' | 'hash';
  transaction?: Transaction;
  draft?: CapturedDraft;
}

const UNIVERSAL_STRICT_IGNORE_PATTERNS: readonly RegExp[] = [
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
  /\b(?:transaction|payment|txn|transfer)\s+(?:has\s+)?(?:failed|declined|unsuccessful)\b/i
];

const NOTIFICATION_ONLY_IGNORE_PATTERNS: readonly RegExp[] = [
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
  /\b(?:offer\s*:|get(?:\s+up\s+to)?|earn(?:\s+up\s+to)?|win|won|avail|unlock|scratch(?:\s*(?:&|and)\s*win)?|you\s+saved|payments?\s+up\s+to|safer\s+payments\s+up\s+to)\b[^.\n]*?(?:\b(?:cashback|reward|voucher|coupon|saved|fingerprint)\b|(?:₹|rs\.?|inr)\s*[0-9,.]+)[^.\n]*/gi;

const RECEIPT_NOISE_LINE_REGEX =
  /\b(?:get(?:\s+up\s+to)?|earn(?:\s+up\s+to)?|win|won|avail|unlock|scratch(?:\s*(?:&|and)\s*win)?)\b.*\b(?:cashback|reward|voucher|coupon|offer)\b|\b(?:cashback|reward)\s+(?:up\s+to|worth|pending|eligible)\b|\byou\s+saved\b|\b(?:pay\s+securely\s+with\s+fingerprint|enjoy\s+seamless\s+and\s+safer\s+payments|activate\s+now|still\s+having\s+trouble|have\s+an\s+issue|having\s+issues\??|need\s+help|get\s+help|contact\s+(?:phonepe\s+)?support|powered\s+by|verified\s+merchant|share\s+receipt|download\s+invoice|download\s+receipt|split\s+(?:expense|bill)|repeat\s+payment|pay\s+again|order\s+again|review\s*&\s*earn|view\s+(?:history|details)|check\s+balance|customer\s+support)\b/i;

const AMOUNT_REGEX =
  /(?:₹|\brs\.?|\binr\.?)\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?|0\.[0-9]{1,2})|([1-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:rs\.?|inr\.?)(?!\w)/i;

const LABELED_RECEIPT_TOTAL_REGEX =
  /\b(?:grand\s+total|total\s+bill|bill\s+total|total\s+paid|paid\s+amount|amount\s+paid|net\s+payable|payable\s+amount|net\s+total|bill\s+amount|invoice\s+total|total\s+fare|ride\s+total|to\s+pay|total\s+amount|total)\s*[:\-]?\s*(?:[₹?RZTFS§¥*$€£]|\brs\.?|\binr\.?)?\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?|0\.[0-9]{1,2})/i;

const LABELED_RECEIPT_TOTAL_LINE_REGEX =
  /^(?:grand\s+total|total\s+bill|bill\s+total|total\s+paid|paid\s+amount|amount\s+paid|net\s+payable|payable\s+amount|net\s+total|bill\s+amount|invoice\s+total|total\s+fare|ride\s+total|to\s+pay|total\s+amount|total|paid)\b\s*[:\-]?\s*(?:[₹?RZTFS§¥*$€£]|rs\.?|inr\.?)?\s*[0-9]/i;

const LABELED_RECEIPT_HEADER_ONLY_REGEX =
  /^(?:grand\s+total|total\s+bill|bill\s+total|total\s+paid|paid\s+amount|amount\s+paid|net\s+payable|payable\s+amount|net\s+total|bill\s+amount|invoice\s+total|total\s+fare|ride\s+total|to\s+pay|total\s+amount|total|paid)\b\s*[:\-]?$/i;

const VERB_AMOUNT_REGEX =
  /\b(?:debited|credited|paid|payment|transfer|spent|withdrawn|deducted|received|sent|bill)\s+(?:by|of|for|amt)?\s*(?:[₹?§¥*]|\brs\.?|\binr\.?)?\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?)(?!\s*(?:%|gb|mb|kb|tb|items?|days?|hrs?|min|mins|sec|msgs?|messages?|photos?|files?|km|x|\/|:|am|pm|st|nd|rd|th)\b)\b/i;

const MERCHANT_PATTERNS: readonly RegExp[] = [
  /\b(?:paid\s+to|sent\s+to|trf\s+to|to)\s+([A-Za-z0-9@._&\-\s]{2,40}?)(?=\s+(?:via|using|from|on|for|ref|refno|upi|a\/c|acct|avl|\.)|$)/i,
  /\b(?:at|merchant)\s+([A-Za-z0-9@._&\-\s]{2,40}?)(?=\s+(?:via|using|from|on|for|ref|refno|upi|a\/c|acct|avl|\.)|$)/i,
  /\b(?:info\s*:?\s*(?:upi|imps|neft)\/(?:[0-9]+\/)?([A-Za-z0-9@._&\-\s]{2,40}?)(?=\/|$))/i,
  /\b(?:from)\s+([A-Za-z0-9@._&\-\s]{2,40}?)(?=\s+(?:via|using|into|on|for|ref|refno|upi|a\/c|acct|avl|\.)|$)/i,
  /\bvpa\s+([A-Za-z0-9._-]+@[A-Za-z0-9]+)/i
];

const BALANCE_SEGMENT_REGEX =
  /\b(?:avl\.?|available|curr\.?|closing|clear)\s+(?:bal(?:ance)?|lmt|limit)[^.]*/gi;

const NOISE_NUMBER_SEGMENT_REGEX =
  /(?:\b(?:upi\s*ref|ref\.?\s*(?:no|id|#)?|utr|rrn|txn\s*(?:id|no|#)?|order\s*(?:id|no|#)?|invoice\s*(?:no|#)?|card\s*(?:ending|no)|a\/c|acct|upi\s*id)\s*[:#-]?\s*[a-z0-9*x@.-]{3,}|\b\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}\b|\b\d{1,3}(?:\.\d+)?\s*%)/gi;

const CARD_OR_LIMIT_LABEL_REGEX = /\b(?:credit|debit)\s+(?:card|limit|score)\b/gi;

const NOTIFICATION_WRAPPER_NOISE_REGEX =
  /\b(?:verified\s+(?:business|merchant|caller)|verified\s+by\s+truecaller|spam\s+protection|not\s+you\?\s*call[^.\n]*|sms\s+block\s+upi[^.\n]*|call\s+1800[\d-]+[^.\n]*)\b/gi;

const ACCOUNT_HINT_REGEX =
  /(?:a\/c|acct|account|card|ending|xx+|\*{2,})\s*(?:no\.?)?\s*[:#\-x*\s(]*(?:\b(?:hdfc|sbi|icici|axis|rbl|kotak|salary_acc)\b|[x*\s]*([0-9]{4})\b|\b(hdfc|sbi|icici|axis|rbl|kotak|salary_acc)\b)/i;

const RECEIPT_BANK_OR_NOISE_NAME_REGEX =
  /^(?:bank|a\/c|acct|x+\d+|xxxx|\*+\d+|your|account|card|upi|upi\s*id|cred|cred\s*transaction\s*id|truecaller|messages?|sms\s*organizer|verified\s*(?:business|merchant|caller)|completed|successful|transaction\s*successful|payment\s*successful|paid\s*successfully|paid|received|from|to|banking\s*name|block\s*upi|bill\s*summary|order\s*details|order\s*was\s*delivered|delivered|hdfc\s*bank|state\s*bank(?:\s+of\s+india)?|sbi|icici\s*bank|axis\s*bank|yes\s*bank|kotak(?:\s+mahindra)?\s*bank|rupay|dreampurse)$/i;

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
  /\bsent\s+successfully\b/i,
  /\bpayment\s+successful\b/i,
  /\bpayment\s+done\b/i,
  /\btransaction\s+successful\b/i,
  /\btransfer\s+successful\b/i,
  /\brecharge\s+successful\b/i,
  /\bdebited\s+successfully\b/i,
  /\border\s+(?:placed|confirmed)\b/i,
  /\bcompleted\b/i,
  /\bsuccessful\b/i,
  /\bpaid\s+via\b/i
];

const RECEIPT_CONTEXT_CUE_REGEX =
  /\b(?:upi|utr|rrn|transaction|txn|successful|completed|paid|received|deposited|credited|debited|total\s+bill|bill\s+summary|order\s+details|grand\s+total|subtotal|sub\s*total|cgst|sgst|igst|gstin|amount|bill|gst|invoice|merchant|banking\s+name|paid\s+to|paid\s+at|sent\s+to|received\s+from|paid\s+via|total\s+fare|ride\s+total|gpay|google\s+pay|phonepe|paytm|bhim|cred|zomato|zepto|swiggy|blinkit|uber|ola|rapido|amazon|flipkart)\b/i;

function normalizeOcrNumberText(input: string): string {
  return input
    .replace(/(\d)\s*([,.])\s*(\d)/g, '$1$2$3')
    .replace(/([₹])\s+([0-9])/g, '$1$2')
    .replace(/(^|\s)[?§¥*]\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?)/g, '$1₹$2');
}

function isReceiptBankAccountLine(line: string): boolean {
  return /\b(?:bank|a\/c|acct|account|hdfc|sbi|icici|axis|kotak|yescred|\*{2,}|xx+\s*\d{2,}|ending\s+\d{4})\b/i.test(line);
}

function sanitizeReceiptCandidateName(raw: string): string {
  const cleaned = raw
    .replace(/^[:\-\s]+/, '')
    .replace(/\s+(?:₹|rs\.?|inr\.?)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?.*$/i, '')
    .replace(/\s+[RFTZS][0-9][0-9,]*(?:\.[0-9]{1,2})?\s*$/i, '')
    .replace(/\s+[a-z0-9._-]+@[a-z0-9]+$/i, '')
    .replace(/\b(?:verified\s+merchant|banking\s+name|upi\s*id|completed|successful|transaction\s+id)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2 || cleaned.length > 48) return '';
  if (/^\d{7,}$/.test(cleaned.replace(/\s+/g, ''))) return '';
  if (/^\+?\d[\d\s-]{8,}$/.test(cleaned)) return '';
  if (RECEIPT_BANK_OR_NOISE_NAME_REGEX.test(cleaned)) return '';
  return cleaned;
}

function isCurrencyAmountOnlyLine(line: string): boolean {
  return /^(?:₹|rs\.?|inr\.?)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?(?:\s+(?:successful|completed|paid))?$/i.test(
    line.trim()
  );
}

function extractReceiptMerchant(lines: string[], type: TransactionType): string {
  let heroMerchantHint = '';
  const filteredLines: string[] = [];
  for (const l of lines) {
    const merchantTag = l.match(/^\[HERO_MERCHANT\]\s*(.+)$/i);
    if (merchantTag?.[1]) {
      heroMerchantHint = sanitizeReceiptCandidateName(merchantTag[1]);
      continue;
    }
    if (!/^\[HERO_AMOUNT\]/i.test(l) && !RECEIPT_NOISE_LINE_REGEX.test(l)) {
      filteredLines.push(l);
    }
  }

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
      ? /^(?:received\s+from|from)\b\s*[:\-]?\s*(.*)$/i
      : /^(?:paid\s+to|paid\s+at|spent\s+at|sent\s+to|paying|transferred\s+to|trf\s+to|to)\b\s*[:\-]?\s*(.*)$/i;
  const secondaryLabelRegex =
    type === 'income'
      ? /^(?:paid\s+by|sent\s+by)\b\s*[:\-]?\s*(.*)$/i
      : /^(?:merchant|at)\b\s*[:\-]?\s*(.*)$/i;

  for (const labelRx of [primaryLabelRegex, secondaryLabelRegex]) {
    for (let i = 0; i < filteredLines.length; i += 1) {
      const line = filteredLines[i]!;
      if (/\b(?:upi\s*id|transaction\s*id|paid\s+from\s+upi)\b/i.test(line)) {
        continue;
      }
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

  // 3. CRED & standalone receipt header: short merchant title immediately above hero "₹272 SUCCESSFUL" row
  for (let i = 1; i < filteredLines.length; i += 1) {
    const line = filteredLines[i]!;
    if (isCurrencyAmountOnlyLine(line) && /\bsuccessful|completed\b/i.test(line)) {
      const prev = filteredLines[i - 1]!;
      if (!isReceiptBankAccountLine(prev)) {
        const cand = sanitizeReceiptCandidateName(prev);
        if (cand) return cand;
      }
    }
  }

  // 4. Food/grocery Order Details screen ("Order Details" -> "Order was delivered" -> Restaurant/Store Name)
  for (let i = 0; i < filteredLines.length - 1; i += 1) {
    if (/\border\s+details\b/i.test(filteredLines[i]!)) {
      for (let j = i + 1; j < Math.min(filteredLines.length, i + 4); j += 1) {
        const next = filteredLines[j]!;
        if (/^(?:order\s+was\s+delivered|delivered|arrived\s+in\b)/i.test(next)) continue;
        if (/^(?:order\s*#|order\s*id|\d+\s+items?\s+in\s+order|\d+\s*x\s+)/i.test(next)) break;
        if (!isReceiptBankAccountLine(next) && !isCurrencyAmountOnlyLine(next)) {
          const cand = sanitizeReceiptCandidateName(next);
          if (cand) return cand;
        }
        break;
      }
    }
  }

  if (heroMerchantHint) return heroMerchantHint;
  if (bankingNameFallback) return bankingNameFallback;

  // 5. Fallback app/store signature (cropped quick-commerce/ride receipts & printed store/restaurant paper bills)
  const joined = filteredLines.join(' ');
  if (/\bhandling\s+fee\b/i.test(joined) && /\bitems?\s+in\s+order\b|\barrived\s+in\b/i.test(joined)) {
    return 'Zepto';
  }
  if (/\bgold\s+subscription\s+fee\b|\brestaurant\s+packaging\s+charges\b/i.test(joined)) {
    return 'Zomato';
  }
  if (/\bswiggy\b|\binstamart\b/i.test(joined)) {
    return /\binstamart\b/i.test(joined) ? 'Swiggy Instamart' : 'Swiggy';
  }
  if (/\bblinkit\b/i.test(joined)) return 'Blinkit';
  if (/\bthank\s+you\s+for\s+riding\b|\btrip\s+fare\b|\bride\s+total\b/i.test(joined)) {
    if (/\buber\b/i.test(joined)) return 'Uber';
    if (/\bola\b/i.test(joined)) return 'Ola';
    if (/\brapido\b/i.test(joined)) return 'Rapido';
  }

  // 6. Printed paper/PDF invoice header fallback: clean store name near top of a receipt/invoice
  if (/\b(?:grand\s+total|subtotal|sub\s*total|cgst|sgst|gstin|invoice|bill\s*(?:no|summary|total)|tax\s+invoice)\b/i.test(joined)) {
    for (let i = 0; i < Math.min(filteredLines.length, 4); i += 1) {
      const topLine = filteredLines[i]!;
      if (
        /^(?:tax\s+invoice|invoice|bill\s+summary|order\s*#|receipt|cash\s+memo|welcome|gstin\b|phone\b|tel\b|ph\b)/i.test(topLine) ||
        isReceiptBankAccountLine(topLine) ||
        isCurrencyAmountOnlyLine(topLine) ||
        /\b\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}\b/.test(topLine)
      ) {
        continue;
      }
      const cand = sanitizeReceiptCandidateName(topLine);
      if (cand) return cand;
    }
  }
  return '';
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
      (l) => /^(?:from|debited\s+from|paid\s+from|paid\s+via)\s*[:\-]?/i.test(l) && isReceiptBankAccountLine(l)
    );
    const hasOrderBillExpense = receiptLines.some((l) =>
      /\b(?:total\s+bill|bill\s+summary|handling\s+fee|paid\s+via)\b/i.test(l)
    );

    if ((hasFromPerson && hasToSelfBank) || (hasToSelfBank && !hasToRecipient && !hasOrderBillExpense)) {
      receiptLayoutIncome = true;
    }
    if ((hasToRecipient && hasFromSelfBank) || (hasFromSelfBank && !hasFromPerson) || hasOrderBillExpense) {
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
  let matchStart = 0;
  let matchEnd = clean.length;

  const dmyNamed = clean.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*,?\s*['’]?(20[2-3]\d|[2-3]\d)\b/i
  );
  const mdyNamed = clean.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*['’]?(20[2-3]\d|[2-3]\d)\b/i
  );
  const numericDmy = clean.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20[2-3]\d|\d{2})\b/);

  const normalizeShortYear = (raw: string): number => {
    const val = Number(raw);
    return val < 100 ? 2000 + val : val;
  };

  if (dmyNamed) {
    day = Number(dmyNamed[1]);
    monthIndex = months[dmyNamed[2]!.toLowerCase()] ?? null;
    year = normalizeShortYear(dmyNamed[3]!);
    matchStart = dmyNamed.index ?? 0;
    matchEnd = matchStart + dmyNamed[0].length;
  } else if (mdyNamed) {
    monthIndex = months[mdyNamed[1]!.toLowerCase()] ?? null;
    day = Number(mdyNamed[2]);
    year = normalizeShortYear(mdyNamed[3]!);
    matchStart = mdyNamed.index ?? 0;
    matchEnd = matchStart + mdyNamed[0].length;
  } else if (numericDmy) {
    day = Number(numericDmy[1]);
    monthIndex = Number(numericDmy[2]) - 1;
    year = normalizeShortYear(numericDmy[3]!);
    matchStart = numericDmy.index ?? 0;
    matchEnd = matchStart + numericDmy[0].length;
  }

  if (year === null || monthIndex === null || day === null) return null;
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;

  let hour = now.getHours();
  let minute = now.getMinutes();
  const nearDateWindow = clean.slice(Math.max(0, matchStart - 24), Math.min(clean.length, matchEnd + 24));
  const timeMatch =
    nearDateWindow.match(/\b(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/i) ??
    clean.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)\b/i) ??
    clean.match(/\b(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/i);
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

function pickLastCurrencyFromLine(line: string): string | undefined {
  const currencyRx = /(?:₹|\brs\.?|\binr\.?|\$|€|£)\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?|0\.[0-9]{1,2})/gi;
  let last: string | undefined;
  let m: RegExpExecArray | null;
  while ((m = currencyRx.exec(line)) !== null) {
    last = m[1];
  }
  if (last) return last;

  // Printed paper/PDF bills often omit currency symbols on the Total line (e.g. "Total  315.00")
  const numRx = /\b([1-9][0-9,]*(?:\.[0-9]{1,2})?|0\.[0-9]{1,2})\b/g;
  while ((m = numRx.exec(line)) !== null) {
    last = m[1];
  }
  return last;
}

const SUMMARY_OR_SUBTOTAL_LINE_REGEX =
  /^(?:item\s+total|sub\s*total|subtotal|total\s+(?:bill|paid|amount|fare|savings|discount|tax|mrp|items?|qty)|bill\s+total|grand\s+total|paid\s+amount|amount\s+paid|net\s+(?:payable|total)|payable\s+amount|bill\s+amount|invoice\s+total|ride\s+total|to\s+pay|total|paid|delivery(?:\s+partner)?\s+fee.*\bfree\b)\b/i;

function extractReceiptLineItems(
  lines: string[],
  expectedTotalMinor: number,
  decimalPlaces: number
): TransactionLineItem[] | undefined {
  const joined = lines.join(' ');
  const looksLikeBillSummary =
    /\b(?:bill\s+summary|item\s+total|sub\s*total|subtotal|total\s+bill|grand\s+total|items?\s+in\s+order|order\s+details|cgst|sgst|gst\b|handling\s+fee|platform\s+fee|packaging\s+charges|tax\s+invoice)\b/i.test(
      joined
    );
  if (!looksLikeBillSummary) return undefined;

  const items: TransactionLineItem[] = [];
  for (const rawLine of lines) {
    if (/^\[HERO_/i.test(rawLine)) continue;
    const cleanLine = rawLine.replace(/\s+/g, ' ').trim();
    if (!cleanLine || SUMMARY_OR_SUBTOTAL_LINE_REGEX.test(cleanLine)) continue;
    if (/\bfree\b$/i.test(cleanLine)) continue;
    if (PROMO_CASHBACK_NOISE_REGEX.test(cleanLine) || RECEIPT_NOISE_LINE_REGEX.test(cleanLine)) {
      PROMO_CASHBACK_NOISE_REGEX.lastIndex = 0;
      continue;
    }

    const currencyPriceMatch = cleanLine.match(
      /^(.*?)\s+(?:(-\s*)?(?:₹|\brs\.?|\binr\.?|\$|€|£)|(?:₹|\brs\.?|\binr\.?|\$|€|£)\s*(-))\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*$/i
    );
    // Support printed bills where line prices are explicit decimals without currency symbol (e.g. "2 x Masala Dosa 240.00")
    const decimalPriceMatch = currencyPriceMatch
      ? null
      : cleanLine.match(/^(.*?)\s+(-)?([1-9][0-9,]*\.[0-9]{2}|0\.[0-9]{2})\s*$/);

    const rawTitle = (currencyPriceMatch?.[1] ?? decimalPriceMatch?.[1] ?? '').trim();
    const rawNum = currencyPriceMatch?.[4] ?? decimalPriceMatch?.[3];
    if (!rawTitle || !rawNum || rawTitle.length < 2) continue;

    let title = rawTitle;

    let quantity = 1;
    const qtyMatch = title.match(/^(\d+)\s*[x×]\s+(.+)$/i);
    if (qtyMatch?.[1] && qtyMatch?.[2]) {
      quantity = Math.max(1, Number.parseInt(qtyMatch[1], 10));
      title = qtyMatch[2].trim();
    }

    if (
      /^(?:item\s+total|sub\s*total|subtotal|total\s+bill|bill\s+total|grand\s+total|total|paid|you\s+saved|balance|change|tendered)\b/i.test(
        title
      ) ||
      /^\d+(?:\.\d+)?\s*(?:g|kg|ml|l|pcs|units?|pack)\b/i.test(title) ||
      /•\s*\d+\s*units?\b/i.test(title)
    ) {
      continue;
    }

    const rawMinor = parseMajorToMinor(rawNum, decimalPlaces);
    if (rawMinor <= 0) continue;
    const isNegative =
      Boolean(currencyPriceMatch?.[2] || currencyPriceMatch?.[3] || decimalPriceMatch?.[2]) ||
      /\b(?:discount|coupon|promo)\b/i.test(title);
    const amountMinor = isNegative ? -rawMinor : rawMinor;

    items.push({
      id: `ocr-item-${items.length + 1}`,
      title: title.slice(0, 80),
      amountMinor,
      quantity
    });
  }

  if (items.length < 2) return undefined;
  const itemsSum = computeLineItemsTotalMinor(items);
  if (Math.abs(itemsSum - expectedTotalMinor) > 100) {
    return undefined;
  }
  return items;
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

  const lines: string[] = [];
  if (isReceiptMode) {
    for (let i = 0; i < rawLines.length; i += 1) {
      const l = rawLines[i]!;
      const prev = i > 0 ? rawLines[i - 1]! : '';
      if (!/^\[HERO_/i.test(l) && RECEIPT_NOISE_LINE_REGEX.test(l)) {
        continue;
      }
      // Drop standalone amount lines directly under "... up to" promo banners (e.g. PhonePe ₹10,000)
      if (/\bup\s+to\s*$/i.test(prev) && /^(?:₹|rs\.?|inr\.?)?\s*[0-9,.]+\.?$/i.test(l)) {
        continue;
      }
      lines.push(l);
    }
  } else {
    lines.push(...rawLines);
  }

  const effectiveRawText = isReceiptMode ? lines.join('\n') : normalizeOcrNumberText(rawText);
  const text = effectiveRawText.replace(/\s+/g, ' ').trim();
  if (!text) return null;

  for (const ignore of UNIVERSAL_STRICT_IGNORE_PATTERNS) {
    if (ignore.test(text)) {
      return null;
    }
  }

  const hasHeroAmountTag = isReceiptMode && /\[HERO_AMOUNT\]/i.test(effectiveRawText);
  const hasReceiptContextCue = isReceiptMode && (RECEIPT_CONTEXT_CUE_REGEX.test(text) || hasHeroAmountTag);
  if (!isReceiptMode || !hasReceiptContextCue) {
    for (const ignore of NOTIFICATION_ONLY_IGNORE_PATTERNS) {
      if (ignore.test(text)) {
        return null;
      }
    }
  }

  // Mask "Credit Card" / "Debit Card" labels and promo cashback footers before matching expense vs income verbs.
  const textForVerbs = text
    .replace(CARD_OR_LIMIT_LABEL_REGEX, ' ')
    .replace(PROMO_CASHBACK_NOISE_REGEX, ' ');

  const direction = resolveReceiptAndAlertType(textForVerbs, lines, isReceiptMode);

  if (!direction.matchedSignal && !hasReceiptContextCue) {
    return null;
  }

  const heroMatch = effectiveRawText.match(/\[HERO_AMOUNT\]\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  const textWithoutHeroTags = text
    .replace(/\[HERO_AMOUNT\]\s*[^\s]+/gi, ' ')
    .replace(/\[HERO_MERCHANT\]\s*[^\n]+/gi, ' ')
    .trim();
  const cleanBodyText = lines
    .filter((l) => !/^\[HERO_/i.test(l))
    .join(' ')
    .trim();
  const textForAmount = cleanBodyText
    .replace(PROMO_CASHBACK_NOISE_REGEX, ' ')
    .replace(BALANCE_SEGMENT_REGEX, ' ')
    .replace(NOISE_NUMBER_SEGMENT_REGEX, ' ')
    .trim();

  let labeledLineAmount: string | undefined;
  if (isReceiptMode) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      if (/^\[HERO_/i.test(line)) continue;
      if (LABELED_RECEIPT_TOTAL_LINE_REGEX.test(line)) {
        labeledLineAmount = pickLastCurrencyFromLine(line);
        if (labeledLineAmount) break;
      }
      if (LABELED_RECEIPT_HEADER_ONLY_REGEX.test(line) && lines[i + 1]) {
        const nextLine = lines[i + 1]!;
        if (/^(?:[₹?RZTFS§¥*$€£]|rs\.?|inr\.?)?\s*[1-9][0-9,]*(?:\.[0-9]{1,2})?$/i.test(nextLine)) {
          labeledLineAmount = pickLastCurrencyFromLine(nextLine);
          if (labeledLineAmount) break;
        }
      }
    }
  }
  const labeledReceiptMatch = isReceiptMode && !labeledLineAmount
    ? textForAmount.match(LABELED_RECEIPT_TOTAL_REGEX)
    : null;
  const currencyMatch =
    textForAmount.match(AMOUNT_REGEX) ??
    textWithoutHeroTags
      .replace(PROMO_CASHBACK_NOISE_REGEX, ' ')
      .replace(BALANCE_SEGMENT_REGEX, ' ')
      .match(AMOUNT_REGEX);
  const verbMatch = currencyMatch || labeledLineAmount || labeledReceiptMatch ? null : textForAmount.match(VERB_AMOUNT_REGEX);
  let verbAmount = verbMatch?.[1];
  if (verbAmount && !verbAmount.includes('.') && !verbAmount.includes(',') && verbAmount.length >= 6) {
    verbAmount = undefined;
  }
  let rawAmount =
    heroMatch?.[1] ??
    (isReceiptMode ? labeledLineAmount ?? labeledReceiptMatch?.[1] : undefined) ??
    currencyMatch?.[1] ??
    currencyMatch?.[2] ??
    verbAmount;

  if (!rawAmount && isReceiptMode) {
    for (const line of lines) {
      if (/^\[HERO_/i.test(line)) continue;
      // Match standalone receipt amount lines (allowing OCR symbols like ?/R/F/T/Z/¥/* misread for ₹)
      const standalone = line.match(/^(?:[₹?RFTZS§¥*$€£]\s*)?([1-9][0-9,]{0,6}(?:\.[0-9]{1,2})?)$/i);
      const statusAmount = standalone
        ? null
        : line.match(/^(?:[₹?RFTZS§¥*$€£]\s*)?([1-9][0-9,]{0,6}(?:\.[0-9]{1,2})?)\s+(?:successful|completed|paid)\b/i);
      const m = standalone ?? statusAmount;
      if (m?.[1]) {
        const numeric = Number.parseFloat(m[1].replace(/,/g, ''));
        if (Number.isFinite(numeric) && numeric > 0 && !(Number.isInteger(numeric) && numeric >= 2020 && numeric <= 2035)) {
          rawAmount = m[1];
          break;
        }
      }
    }
  }

  if (!rawAmount && isReceiptMode) {
    for (const line of lines) {
      if (/^\[HERO_/i.test(line) || isReceiptBankAccountLine(line)) continue;
      if (PROMO_CASHBACK_NOISE_REGEX.test(line) || /\b(?:order|utr|rrn|txn|ref|id|mins?|items?)\b|[:\/%]/i.test(line)) {
        PROMO_CASHBACK_NOISE_REGEX.lastIndex = 0;
        continue;
      }
      const trailing = line.match(/^.+\s+(?:[₹?RFTZS§¥*$€£]\s*)?([1-9][0-9,]{0,5}(?:\.[0-9]{1,2})?)$/);
      if (!trailing?.[1]) continue;
      const numeric = Number.parseFloat(trailing[1].replace(/,/g, ''));
      if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 500000) continue;
      if (Number.isInteger(numeric) && numeric >= 2020 && numeric <= 2035) continue;
      rawAmount = trailing[1];
      break;
    }
  }
  if (!rawAmount) return null;

  const decimalPlaces = options.decimalPlaces ?? 2;
  const amountMinor = parseMajorToMinor(rawAmount, decimalPlaces);
  if (amountMinor <= 0 || amountMinor >= 10_000_000 * Math.pow(10, decimalPlaces)) return null;

  // Require an explicit debit/credit/receipt signal so promotional alerts never false-capture
  if (
    !direction.matchedSignal &&
    !(isReceiptMode && (heroMatch?.[1] || currencyMatch || labeledLineAmount || labeledReceiptMatch))
  ) {
    return null;
  }

  const type = direction.type;
  const confidence = direction.confidence;

  const cleanedForMerchant = cleanBodyText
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
  const accountHint = (accountMatch?.[1] ?? accountMatch?.[2])?.trim() ?? null;
  const occurredAtIso = options.occurredAtIso ?? new Date().toISOString();
  const note = merchant ? `${merchant} (Auto-captured)` : cleanedForMerchant.slice(0, 80);
  const items = isReceiptMode ? extractReceiptLineItems(lines, amountMinor, decimalPlaces) : undefined;
  const externalRef = extractTransactionReference(lines, cleanBodyText);
  const dedupeHash = computeDedupeHash(type, amountMinor, merchant || cleanBodyText || text, occurredAtIso);
  const captureFingerprint = externalRef
    ? computeDedupeHash(type, amountMinor, `ref:${externalRef}`, '1970-01-01T00:00:00.000Z')
    : dedupeHash;

  return {
    type,
    amountMinor,
    merchant,
    accountHint,
    note,
    confidence,
    dedupeHash,
    externalRef,
    captureFingerprint,
    ...(items && items.length > 0 ? { items } : {})
  };
}

const REFERENCE_LABEL_HEADER_REGEX =
  /^(?:utr|rrn|upi\s+transaction\s+id|upi\s*ref\.?(?:\s*no)?|phonepe\s+transaction\s+id|google\s+transaction\s+id|cred\s+transaction\s+id|transaction\s+id|txn\s*(?:id|no)|ref\.?\s*(?:no|id|#)?|order\s*(?:id|no)|invoice\s*(?:no|id)?)\s*[:#\-]?$/i;

const REFERENCE_INLINE_REGEXES: readonly RegExp[] = [
  /\b(?:utr|upi\s+transaction\s+id|upi\s*ref\.?(?:\s*no)?|rrn|phonepe\s+transaction\s+id|google\s+transaction\s+id|cred\s+transaction\s+id|transaction\s+id|txn\s*(?:id|no)|ref\.?\s*(?:no|id|#)?)\s*[:#\-\s]+\s*([A-Za-z0-9][A-Za-z0-9-]{5,44})\b/i,
  /\border\s*(?:id|no|#)?\s*[:#\-\s]+\s*#?([A-Za-z0-9][A-Za-z0-9-]{4,32})\b/i,
  /\binvoice\s*(?:no|id|#)\s*[:#\-\s]+\s*#?([A-Za-z0-9][A-Za-z0-9-]{4,32})\b/i
];

function sanitizeReferenceToken(raw: string): string | null {
  const clean = raw.trim().replace(/^#+/, '').replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  if (clean.length < 5 || clean.length > 44) return null;
  if (!/\d/.test(clean)) return null;
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(raw.trim())) return null;
  return clean;
}

export function extractTransactionReference(lines: readonly string[], flatText = ''): string | null {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!.trim();
    if (!line || /^\[HERO_/i.test(line)) continue;

    for (const rx of REFERENCE_INLINE_REGEXES) {
      const m = line.match(rx);
      if (m?.[1]) {
        const ref = sanitizeReferenceToken(m[1]);
        if (ref) return ref;
      }
    }

    if (REFERENCE_LABEL_HEADER_REGEX.test(line) && lines[i + 1]) {
      const nextToken = lines[i + 1]!.trim().split(/\s+/)[0] ?? '';
      const ref = sanitizeReferenceToken(nextToken);
      if (ref) return ref;
    }
  }

  if (flatText) {
    for (const rx of REFERENCE_INLINE_REGEXES) {
      const m = flatText.match(rx);
      if (m?.[1]) {
        const ref = sanitizeReferenceToken(m[1]);
        if (ref) return ref;
      }
    }
  }
  return null;
}

export function findExactDuplicateMatch(
  candidate: {
    type: TransactionType;
    amountMinor: number;
    dedupeHash: string;
    externalRef?: string | null;
    captureFingerprint?: string | null;
  },
  transactions: readonly Transaction[],
  drafts: readonly CapturedDraft[],
  options?: { excludeDraftId?: string; skipLegacyHash?: boolean }
): DuplicateMatchResult | null {
  const activeTxs = transactions.filter((t) => !t.deletedAt);
  const candRef = candidate.externalRef?.trim().toUpperCase() || null;

  // 1. Exact transaction / order reference match (survives edited notes; cleared immediately if deleted)
  if (candRef) {
    const refDraft = drafts.find(
      (d) =>
        d.id !== options?.excludeDraftId &&
        d.type === candidate.type &&
        d.amountMinor === candidate.amountMinor &&
        d.externalRef?.trim().toUpperCase() === candRef
    );
    if (refDraft) {
      return { reason: 'reference', draft: refDraft };
    }

    const refTx = activeTxs.find(
      (t) =>
        t.type === candidate.type &&
        t.amountMinor === candidate.amountMinor &&
        t.externalRef?.trim().toUpperCase() === candRef
    );
    if (refTx) {
      return { reason: 'reference', transaction: refTx };
    }
  }

  // 2. Stored capture fingerprint match (survives renamed note on Transactions; cleared immediately if deleted)
  const candFp = candidate.captureFingerprint || candidate.dedupeHash;
  if (candFp) {
    const fpDraft = drafts.find(
      (d) =>
        d.id !== options?.excludeDraftId &&
        (d.captureFingerprint === candFp || d.dedupeHash === candidate.dedupeHash)
    );
    if (fpDraft) {
      return { reason: 'fingerprint', draft: fpDraft };
    }

    const fpTx = activeTxs.find(
      (t) => t.captureFingerprint === candFp || (candidate.dedupeHash && t.captureFingerprint === candidate.dedupeHash)
    );
    if (fpTx) {
      return { reason: 'fingerprint', transaction: fpTx };
    }
  }

  // 3. Fallback legacy note+time hash for pre-existing records saved without captureFingerprint
  if (!options?.skipLegacyHash && candidate.dedupeHash) {
    const hashTx = activeTxs.find(
      (t) =>
        t.type === candidate.type &&
        t.amountMinor === candidate.amountMinor &&
        (computeDedupeHash(
          t.type,
          t.amountMinor,
          t.note.replace(/\s*\(Auto-captured\)\s*/gi, '').trim(),
          t.occurredAt
        ) === candidate.dedupeHash ||
          computeDedupeHash(t.type, t.amountMinor, t.note, t.occurredAt) === candidate.dedupeHash)
    );
    if (hashTx) {
      return { reason: 'hash', transaction: hashTx };
    }
  }

  return null;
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

  // Extract masked/prefixed 4-digit account & card suffixes (e.g. "XXXXXX6026", "HDFC Bank 6026", "Card (XXXX XXXX 7716)")
  const tails = new Set<string>();
  const tailRegex =
    /(?:([x*]{2,})|(?:\b(?:bank|a\/c|acct|account|card|ending|via|debited\s+from)\b[^0-9\n]{0,18}))[\s(x*#\-]*([0-9]{4})\b/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tailRegex.exec(text)) !== null) {
    const digits = tm[2]!;
    const hasMaskPrefix = Boolean(tm[1]);
    const yearNum = Number(digits);
    if (!hasMaskPrefix && yearNum >= 2018 && yearNum <= 2035) continue;
    tails.add(digits);
  }

  const mentionsCard = /\b(?:paid\s+via\s*:?\s*card|card\s*\([x*\s]*\d{4}\)|credit\s*card)\b/i.test(text);
  const bankKeywords = ['hdfc', 'icici', 'sbi', 'axis', 'kotak', 'yes', 'idfc', 'rbl', 'indusind', 'federal', 'cred'];

  let bestAccount: Account | null = null;
  let bestScore = 0;

  for (const acc of active) {
    let score = 0;
    const accLower = acc.name.toLowerCase();
    const clean = accLower.replace(/[_-]+/g, ' ').trim();

    if (lower.includes(accLower) || (clean.length >= 3 && lower.includes(clean))) {
      score += 100;
    }

    const accTails = accLower.match(/\b\d{4}\b/g) ?? [];
    for (const tail of accTails) {
      if (tails.has(tail)) {
        score += 80;
      }
    }

    for (const bk of bankKeywords) {
      if (accLower.includes(bk) && new RegExp(`\\b${bk}\\b`, 'i').test(text)) {
        score += 25;
      }
    }

    if (mentionsCard && acc.accountKind === 'credit_card') {
      score += score > 0 ? 20 : 12;
    }

    if (score > bestScore) {
      bestScore = score;
      bestAccount = acc;
    }
  }

  if (bestAccount && bestScore > 0) {
    return bestAccount;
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
