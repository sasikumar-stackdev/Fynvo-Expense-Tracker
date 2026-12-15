import { MerchantRule } from '../models/entities.js';
import { parseTransactionText } from './transaction-parser.js';

const CANONICAL_BRANDS: ReadonlyArray<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\bswiggy(?:\s+bundl|\s+instamart)?\b/i, canonical: 'Swiggy' },
  { pattern: /\binstamart\b/i, canonical: 'Swiggy Instamart' },
  { pattern: /\bzomato\b/i, canonical: 'Zomato' },
  { pattern: /\buber\b/i, canonical: 'Uber' },
  { pattern: /\bola\s*cabs?\b|\banitechnologies\b|\bola\b/i, canonical: 'Ola' },
  { pattern: /\brapido\b/i, canonical: 'Rapido' },
  { pattern: /\bdmart\b|\bavenue\s*supermarts?\b/i, canonical: 'DMart' },
  { pattern: /\bblinkit\b|\bgrofers\b/i, canonical: 'Blinkit' },
  { pattern: /\bzepto\b/i, canonical: 'Zepto' },
  { pattern: /\bbigbasket\b/i, canonical: 'BigBasket' },
  { pattern: /\bamazon(?:\s*pay|\s*india|\s*seller)?\b|\bamzn\b/i, canonical: 'Amazon' },
  { pattern: /\bflipkart\b/i, canonical: 'Flipkart' },
  { pattern: /\bmyntra\b/i, canonical: 'Myntra' },
  { pattern: /\bnykaa\b/i, canonical: 'Nykaa' },
  { pattern: /\bstarbucks\b/i, canonical: 'Starbucks' },
  { pattern: /\bnetflix\b/i, canonical: 'Netflix' },
  { pattern: /\bspotify\b/i, canonical: 'Spotify' },
  { pattern: /\bbookmyshow\b/i, canonical: 'BookMyShow' },
  { pattern: /\birctc\b/i, canonical: 'IRCTC' },
  { pattern: /\bapollo\s*pharm\w*\b/i, canonical: 'Apollo Pharmacy' },
  { pattern: /\bbescom\b/i, canonical: 'BESCOM' },
  { pattern: /\bjio\b/i, canonical: 'Jio' },
  { pattern: /\bairtel\b/i, canonical: 'Airtel' },
  { pattern: /\bgoogle\s*pay\b|\bgpay\b/i, canonical: 'Google Pay' },
  { pattern: /\bphonepe\b/i, canonical: 'PhonePe' },
  { pattern: /\bpaytm\b/i, canonical: 'Paytm' }
];

const RAIL_OR_BANK_TOKENS = new Set([
  'upi',
  'dr',
  'cr',
  'imps',
  'neft',
  'rtgs',
  'pos',
  'ecom',
  'ach',
  'bil',
  'mmt',
  'inb',
  'trf',
  'txn',
  'ref',
  'refno',
  'hdfc',
  'hdfcbk',
  'icici',
  'icicibank',
  'sbi',
  'sbin',
  'axis',
  'utib',
  'kotak',
  'kkbk',
  'yesb',
  'idfb',
  'pytm',
  'okaxis',
  'okhdfcbank',
  'okicici',
  'oksbi',
  'ybl',
  'ibl',
  'axl',
  'p2a',
  'p2m',
  'paytmqr',
  'bharatpe',
  'merchant',
  'auto-captured',
  'payment',
  'paid',
  'to',
  'from',
  'via'
]);

const NOISE_LEGAL_SUFFIX_REGEX =
  /\b(?:private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|llp|india\s+pvt)\b/gi;

function isUnreadableCodeToken(seg: string): boolean {
  const clean = seg.trim();
  if (!clean) return true;
  if (/^[0-9\s\-_.*#x]+$/i.test(clean)) return true;
  if (/^(?:x+|\*+)\d+$/i.test(clean)) return true;
  if (/^paytmqr[a-z0-9]*$/i.test(clean)) return true;
  if (/^q\d{5,}$/i.test(clean)) return true;
  if (/^[a-z0-9._-]+@[a-z0-9]+$/i.test(clean)) {
    const local = clean.split('@')[0] ?? '';
    return /^(?:\d+|paytmqr\w*|q\d+|bharatpe\w*)$/i.test(local);
  }
  const lower = clean.toLowerCase();
  if (RAIL_OR_BANK_TOKENS.has(lower)) return true;
  if (!/[a-z]/i.test(clean)) return true;
  return false;
}

function toSmartTitleCase(text: string): string {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  // Leave already mixed-case readable text as-is (e.g. "iCloud", "McDonald's")
  const hasLower = /[a-z]/.test(trimmed);
  const hasUpper = /[A-Z]/.test(trimmed);
  if (hasLower && hasUpper && !/^[A-Z0-9\s\-_&.]+$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed
    .toLowerCase()
    .replace(/\b([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

/**
 * Cleans messy UPI/bank statement narration or raw payee strings into a readable merchant name.
 * Examples:
 * - "UPI/43412/PAYTMQR28X/RAJU TEA" -> "Raju Tea"
 * - "UPI/DR/434512908/ZOMATO MEDIA PVT LTD/HDFC" -> "Zomato"
 * - "paid to uber@okaxis" -> "Uber"
 */
export function cleanMerchantName(rawInput: string): string {
  let working = rawInput
    .replace(/\s*\(Auto-captured\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!working) return '';

  // Direct brand hit first when unambiguous
  for (const entry of CANONICAL_BRANDS) {
    if (entry.pattern.test(working)) {
      return entry.canonical;
    }
  }

  // Handle slash/pipe-delimited Indian bank narrations (UPI/..., IMPS/..., NEFT/...)
  if (/[\/|]/.test(working)) {
    const segments = working
      .split(/[\/|]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const candidates = segments.filter((seg) => !isUnreadableCodeToken(seg));
    if (candidates.length > 0) {
      // Pick the candidate with the highest alphabetic character count (most human-readable payee name)
      candidates.sort((a, b) => {
        const alphaA = (a.match(/[a-z]/gi) ?? []).length;
        const alphaB = (b.match(/[a-z]/gi) ?? []).length;
        return alphaB - alphaA || b.length - a.length;
      });
      working = candidates[0]!;
    }
  } else if (/-/.test(working) && /^(?:upi|neft|imps|rtgs|pos|bil)[-\s]/i.test(working)) {
    const dashParts = working
      .split(/-+/)
      .map((s) => s.trim())
      .filter((s) => !isUnreadableCodeToken(s));
    if (dashParts.length > 0) {
      working = dashParts[0]!;
    }
  }

  // Strip @upi handles if any readable prefix remains (e.g. "raju.tea@okaxis" -> "raju tea")
  const vpaMatch = working.match(/^([a-z0-9._-]+)@[a-z0-9]+$/i);
  if (vpaMatch?.[1] && !isUnreadableCodeToken(vpaMatch[1])) {
    working = vpaMatch[1].replace(/[._-]+/g, ' ');
  }

  working = working
    .replace(NOISE_LEGAL_SUFFIX_REGEX, ' ')
    .replace(/\b(?:na|none|null)\b/gi, ' ')
    .replace(/[*_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!working) return '';

  for (const entry of CANONICAL_BRANDS) {
    if (entry.pattern.test(working)) {
      return entry.canonical;
    }
  }

  return toSmartTitleCase(working);
}

/**
 * Extracts a durable lowercase substring pattern from a raw alert or bank narration
 * so correcting that transaction teaches a reusable rule.
 */
export function extractLearnPattern(rawSource: string): string {
  const cleanedRaw = rawSource
    .replace(/\s*\(Auto-captured\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanedRaw) return '';

  // For full SMS/notification alerts (containing amounts, A/C, dates like 11/12/26, or Ref/Call footers),
  // extract the parsed payee first so slashes in dates/helplines don't pollute the rule pattern.
  const parsedAlert = parseTransactionText(rawSource);
  if (parsedAlert?.merchant && parsedAlert.merchant.trim().length >= 2) {
    const merchant = parsedAlert.merchant.trim();
    if (!/[\/|]/.test(merchant)) {
      return merchant.toLowerCase();
    }
    return extractLearnPattern(merchant);
  }

  // Prefer extracted payee name when available in slash/pipe bank narrations (CSV/UPI remarks)
  if (/[\/|]/.test(cleanedRaw)) {
    const segments = cleanedRaw
      .split(/[\/|]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const payeeSeg = segments.find((seg) => !isUnreadableCodeToken(seg));
    if (payeeSeg && payeeSeg.length >= 3) {
      return payeeSeg.toLowerCase();
    }
    const qrOrHandle = segments.find(
      (seg) => /^paytmqr[a-z0-9]+$/i.test(seg) || /@/i.test(seg)
    );
    if (qrOrHandle) {
      return qrOrHandle.toLowerCase();
    }
  }

  const normalizedName = cleanMerchantName(cleanedRaw);
  if (
    normalizedName.length >= 3 &&
    !/^(?:auto-?captured|imported record|transaction|expense|income)$/i.test(normalizedName)
  ) {
    return normalizedName.toLowerCase();
  }

  // Fallback: first non-trivial alphanumeric phrase
  const stripped = cleanedRaw
    .replace(/(?:₹|rs\.?|inr)\s*[0-9,]+(?:\.[0-9]{1,2})?/gi, ' ')
    .replace(/\b(?:paid|debited|credited|received|sent|spent|from|to|via|using|gpay|phonepe|paytm|upi|ref|refno|avl|bal)\b/gi, ' ')
    .replace(/\b\d{4,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return stripped.length >= 3 ? stripped.slice(0, 32).toLowerCase() : '';
}

/**
 * Matches an active user or auto-learned merchant rule against raw text/merchant/note.
 * Most specific (longest pattern) active rule wins; ties broken by highest hitCount.
 */
export function matchMerchantRule(
  haystackText: string,
  rules: readonly MerchantRule[]
): MerchantRule | null {
  const lower = haystackText.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!lower) return null;
  const compactHaystack = lower.replace(/[^a-z0-9]/g, '');

  const active = rules
    .filter((r) => !r.deletedAt && r.isActive && r.matchPattern.trim().length >= 2)
    .sort(
      (a, b) =>
        b.matchPattern.trim().length - a.matchPattern.trim().length ||
        b.hitCount - a.hitCount
    );

  for (const rule of active) {
    const pattern = rule.matchPattern.replace(/\s+/g, ' ').trim().toLowerCase();
    if (lower.includes(pattern)) {
      return rule;
    }
    const compactPattern = pattern.replace(/[^a-z0-9]/g, '');
    if (compactPattern.length >= 4 && compactHaystack.includes(compactPattern)) {
      return rule;
    }
  }

  return null;
}
