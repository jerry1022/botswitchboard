import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { ServiceError } from './errors.js';

export const TRUST_LEVELS = ['local', 'cloud', 'untrusted'] as const;
export type TrustLevel = (typeof TRUST_LEVELS)[number];

export const DETECTOR_IDS = [
  'api_key',
  'email',
  'phone',
  'tw_id',
  'credit_card',
  'ipv4',
  'custom',
] as const;
export type DetectorId = (typeof DETECTOR_IDS)[number];

export const PRIVACY_LIMITS = {
  patternLength: 120,
  keywordLength: 80,
  customPatterns: 32,
  previewChars: 8000,
  scanChars: 32_000,
  scanBudget: 256_000,
  matchesPerString: 200,
  hmacChars: 4,
} as const;

export interface DetectorToggles {
  api_key: boolean;
  email: boolean;
  phone: boolean;
  tw_id: boolean;
  credit_card: boolean;
  ipv4: boolean;
  custom: boolean;
}

export interface CustomPattern {
  id: string;
  kind: 'regex' | 'keyword';
  value: string;
  enabled: boolean;
}

export interface PrivacySettings {
  enabled: boolean;
  detectors: DetectorToggles;
  customPatterns: CustomPattern[];
}

export type RedactionCounts = Partial<Record<DetectorId | 'MEMORY' | 'BRAIN', number>>;

export interface RedactResult<T> {
  value: T;
  counts: RedactionCounts;
  redacted: boolean;
}

export const DEFAULT_DETECTORS: DetectorToggles = {
  api_key: true,
  email: true,
  phone: true,
  tw_id: true,
  credit_card: true,
  ipv4: false,
  custom: true,
};

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  enabled: false,
  detectors: { ...DEFAULT_DETECTORS },
  customPatterns: [],
};

const detectorToggleSchema = z
  .object({
    api_key: z.boolean().optional(),
    email: z.boolean().optional(),
    phone: z.boolean().optional(),
    tw_id: z.boolean().optional(),
    credit_card: z.boolean().optional(),
    ipv4: z.boolean().optional(),
    custom: z.boolean().optional(),
  })
  .strict();

const customPatternSchema = z
  .object({
    id: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9_-]{0,31}$/),
    kind: z.enum(['regex', 'keyword']),
    value: z.string().trim().min(1).max(PRIVACY_LIMITS.patternLength),
    enabled: z.boolean().optional(),
  })
  .strict();

export const privacySettingsPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    detectors: detectorToggleSchema.optional(),
    customPatterns: z.array(customPatternSchema).max(PRIVACY_LIMITS.customPatterns).optional(),
  })
  .strict();

export const privacyPreviewSchema = z
  .object({
    text: z.string().max(PRIVACY_LIMITS.previewChars),
    trustLevel: z.enum(TRUST_LEVELS).optional(),
  })
  .strict();

export const botTrustSchema = z
  .object({
    trustLevel: z.enum(TRUST_LEVELS),
  })
  .strict();

export function isTrustLevel(value: unknown): value is TrustLevel {
  return typeof value === 'string' && (TRUST_LEVELS as readonly string[]).includes(value);
}

export function normalizeTrustLevel(value: unknown): TrustLevel {
  return isTrustLevel(value) ? value : 'cloud';
}

export function mergePrivacySettings(current: PrivacySettings, patch: unknown): PrivacySettings {
  const parsed = privacySettingsPatchSchema.safeParse(patch);
  if (!parsed.success) throw new ServiceError('invalid_input', 'Invalid privacy settings', 400);
  const next: PrivacySettings = {
    enabled: parsed.data.enabled ?? current.enabled,
    detectors: { ...current.detectors, ...(parsed.data.detectors ?? {}) },
    customPatterns: parsed.data.customPatterns
      ? parsed.data.customPatterns.map((item) => normalizeCustomPattern(item))
      : current.customPatterns.map((item) => ({ ...item })),
  };
  return next;
}

export function normalizeCustomPattern(input: {
  id: string;
  kind: 'regex' | 'keyword';
  value: string;
  enabled?: boolean;
}): CustomPattern {
  const value = input.value.trim();
  if (input.kind === 'keyword') {
    if (value.length < 2 || value.length > PRIVACY_LIMITS.keywordLength) {
      throw new ServiceError('invalid_input', 'Custom keyword length is invalid', 400);
    }
  } else {
    assertSafeRegex(value);
  }
  return {
    id: input.id,
    kind: input.kind,
    value,
    enabled: input.enabled !== false,
  };
}

/** Conservative ReDoS guard: reject nested quantifiers, backreferences, lookaround, and long patterns. */
export function assertSafeRegex(pattern: string): void {
  parseSafeRegex(pattern);
}

type SafeRx =
  | { k: 'lit'; c: string }
  | { k: 'any' }
  | { k: 'cls'; neg: boolean; chars: string; ranges: Array<[string, string]> }
  | { k: 'cat'; xs: SafeRx[] }
  | { k: 'alt'; xs: SafeRx[] }
  | { k: 'rep'; x: SafeRx; min: number; max: number }
  | { k: 'bol' }
  | { k: 'eol' };

const SAFE_REGEX_STEPS = 50_000;
const SAFE_REGEX_REPEAT_MAX = 32;

function parseSafeRegex(pattern: string): SafeRx {
  if (pattern.length < 1 || pattern.length > PRIVACY_LIMITS.patternLength) {
    throw new ServiceError('invalid_input', 'Custom regex length is invalid', 400);
  }
  if (/\\[1-9]/.test(pattern) || /\(\?<?[=!]/.test(pattern) || /\(\?</.test(pattern)) {
    throw new ServiceError('invalid_input', 'Custom regex uses a blocked construct', 400);
  }
  if (nestedQuantifier(pattern) || unboundedRepeatOfWildcard(pattern)) {
    throw new ServiceError('invalid_input', 'Custom regex is not safe from catastrophic backtracking', 400);
  }
  const parser = new SafeRegexParser(pattern);
  const ast = parser.parseAlt();
  if (!parser.done()) throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
  return ast;
}

class SafeRegexParser {
  private i = 0;
  constructor(private readonly pattern: string) {}

  done(): boolean {
    return this.i >= this.pattern.length;
  }

  parseAlt(): SafeRx {
    const parts = [this.parseCat()];
    while (this.peek() === '|') {
      this.i += 1;
      parts.push(this.parseCat());
    }
    return parts.length === 1 ? parts[0]! : { k: 'alt', xs: parts };
  }

  private parseCat(): SafeRx {
    const parts: SafeRx[] = [];
    while (!this.done() && this.peek() !== '|' && this.peek() !== ')') {
      parts.push(this.parseQuant());
    }
    if (parts.length === 0) return { k: 'cat', xs: [] };
    return parts.length === 1 ? parts[0]! : { k: 'cat', xs: parts };
  }

  private parseQuant(): SafeRx {
    const atom = this.parseAtom();
    const ch = this.peek();
    if (ch === '*' || ch === '+' || ch === '?') {
      this.i += 1;
      const min = ch === '+' ? 1 : 0;
      const max = ch === '?' ? 1 : SAFE_REGEX_REPEAT_MAX;
      return { k: 'rep', x: atom, min, max };
    }
    if (ch === '{') return this.parseBrace(atom);
    return atom;
  }

  private parseBrace(atom: SafeRx): SafeRx {
    this.i += 1;
    const min = this.readInt();
    let max = min;
    if (this.peek() === ',') {
      this.i += 1;
      max = this.peek() === '}' ? SAFE_REGEX_REPEAT_MAX : this.readInt();
    }
    if (this.peek() !== '}') throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
    this.i += 1;
    if (min > SAFE_REGEX_REPEAT_MAX || max > SAFE_REGEX_REPEAT_MAX || min > max) {
      throw new ServiceError('invalid_input', 'Custom regex repeat is too large', 400);
    }
    return { k: 'rep', x: atom, min, max };
  }

  private parseAtom(): SafeRx {
    const ch = this.peek();
    if (ch === undefined) throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
    if (ch === '(') {
      this.i += 1;
      const body = this.parseAlt();
      if (this.peek() !== ')') throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
      this.i += 1;
      return body;
    }
    if (ch === '[') return this.parseClass();
    if (ch === '.') {
      this.i += 1;
      return { k: 'any' };
    }
    if (ch === '^') {
      this.i += 1;
      return { k: 'bol' };
    }
    if (ch === '$') {
      this.i += 1;
      return { k: 'eol' };
    }
    if (ch === '\\') {
      this.i += 1;
      const next = this.peek();
      if (next === undefined) throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
      this.i += 1;
      return { k: 'lit', c: unescapeClass(next) };
    }
    if ('|*+?{})'.includes(ch)) throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
    this.i += 1;
    return { k: 'lit', c: ch };
  }

  private parseClass(): SafeRx {
    this.i += 1;
    let neg = false;
    if (this.peek() === '^') {
      neg = true;
      this.i += 1;
    }
    let chars = '';
    const ranges: Array<[string, string]> = [];
    while (!this.done() && this.peek() !== ']') {
      const start = this.readClassChar();
      if (this.peek() === '-' && this.pattern[this.i + 1] !== ']') {
        this.i += 1;
        const end = this.readClassChar();
        ranges.push([start, end]);
      } else {
        chars += start;
      }
    }
    if (this.peek() !== ']') throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
    this.i += 1;
    return { k: 'cls', neg, chars, ranges };
  }

  private readClassChar(): string {
    const ch = this.peek();
    if (ch === undefined) throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
    if (ch === '\\') {
      this.i += 1;
      const next = this.peek();
      if (next === undefined) throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
      this.i += 1;
      return unescapeClass(next);
    }
    this.i += 1;
    return ch;
  }

  private readInt(): number {
    const start = this.i;
    while (this.peek() !== undefined && this.peek()! >= '0' && this.peek()! <= '9') this.i += 1;
    if (this.i === start) throw new ServiceError('invalid_input', 'Custom regex is invalid', 400);
    return Number(this.pattern.slice(start, this.i));
  }

  private peek(): string | undefined {
    return this.pattern[this.i];
  }
}

function unescapeClass(ch: string): string {
  if (ch === 'n') return '\n';
  if (ch === 't') return '\t';
  if (ch === 'r') return '\r';
  return ch;
}

function classMatches(node: Extract<SafeRx, { k: 'cls' }>, ch: string): boolean {
  let hit = node.chars.includes(ch);
  if (!hit) {
    for (const [start, end] of node.ranges) {
      if (ch >= start && ch <= end) {
        hit = true;
        break;
      }
    }
  }
  return node.neg ? !hit : hit;
}

function matchSafeRx(
  node: SafeRx,
  text: string,
  index: number,
  steps: { n: number },
  cont: (end: number) => number | null,
): number | null {
  steps.n += 1;
  if (steps.n > SAFE_REGEX_STEPS) return null;
  switch (node.k) {
    case 'lit':
      return text[index] === node.c ? cont(index + 1) : null;
    case 'any':
      return index < text.length && text[index] !== '\n' ? cont(index + 1) : null;
    case 'cls':
      return index < text.length && classMatches(node, text[index]!) ? cont(index + 1) : null;
    case 'bol':
      return index === 0 ? cont(index) : null;
    case 'eol':
      return index === text.length ? cont(index) : null;
    case 'cat':
      return matchCat(node.xs, 0, text, index, steps, cont);
    case 'alt': {
      for (const part of node.xs) {
        const next = matchSafeRx(part, text, index, steps, cont);
        if (next !== null) return next;
      }
      return null;
    }
    case 'rep':
      return matchRep(node, text, index, 0, steps, cont);
  }
}

function matchCat(
  parts: SafeRx[],
  offset: number,
  text: string,
  index: number,
  steps: { n: number },
  cont: (end: number) => number | null,
): number | null {
  if (offset >= parts.length) return cont(index);
  return matchSafeRx(parts[offset]!, text, index, steps, (end) => matchCat(parts, offset + 1, text, end, steps, cont));
}

function matchRep(
  node: Extract<SafeRx, { k: 'rep' }>,
  text: string,
  index: number,
  taken: number,
  steps: { n: number },
  cont: (end: number) => number | null,
): number | null {
  if (taken >= node.max) return taken >= node.min ? cont(index) : null;
  const grown = matchSafeRx(node.x, text, index, steps, (end) => {
    if (end === index) return null;
    return matchRep(node, text, end, taken + 1, steps, cont);
  });
  if (grown !== null) return grown;
  return taken >= node.min ? cont(index) : null;
}

export function findSafeRegexMatches(pattern: string, text: string): Array<{ start: number; end: number; value: string }> {
  const ast = parseSafeRegex(pattern);
  const anchored = pattern.startsWith('^');
  const out: Array<{ start: number; end: number; value: string }> = [];
  const last = anchored ? 0 : text.length;
  for (let start = 0; start <= last; start += 1) {
    const steps = { n: 0 };
    const end = matchSafeRx(ast, text, start, steps, (at) => at);
    if (end === null || end <= start) continue;
    out.push({ start, end, value: text.slice(start, end) });
    if (out.length >= PRIVACY_LIMITS.matchesPerString) break;
    start = end - 1;
    if (anchored) break;
  }
  return out;
}

function nestedQuantifier(pattern: string): boolean {
  let depth = 0;
  let groupHasQuantifier = false;
  const stack: boolean[] = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!;
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '[') {
      i = skipClass(pattern, i);
      continue;
    }
    if (ch === '(') {
      stack.push(groupHasQuantifier);
      depth += 1;
      groupHasQuantifier = false;
      continue;
    }
    if (ch === ')') {
      const innerQuantified = groupHasQuantifier;
      groupHasQuantifier = stack.pop() ?? false;
      depth = Math.max(0, depth - 1);
      const next = pattern[i + 1];
      if (innerQuantified && (next === '*' || next === '+' || next === '?' || next === '{')) return true;
      continue;
    }
    if (ch === '*' || ch === '+' || ch === '{') groupHasQuantifier = true;
  }
  return false;
}

function unboundedRepeatOfWildcard(pattern: string): boolean {
  return /\.\s*[\*\+]/.test(pattern) && /(\.\*){2,}|(\.\+){2,}/.test(pattern.replace(/\s+/g, ''));
}

function skipClass(pattern: string, start: number): number {
  for (let i = start + 1; i < pattern.length; i += 1) {
    if (pattern[i] === '\\') {
      i += 1;
      continue;
    }
    if (pattern[i] === ']') return i;
  }
  return pattern.length - 1;
}

export function placeholder(type: string, value: string, hmacKey: string): string {
  const digest = createHmac('sha256', hmacKey).update(`${type}\0${value}`, 'utf8').digest('hex');
  return `[REDACTED:${type}#${digest.slice(0, PRIVACY_LIMITS.hmacChars)}]`;
}

interface Match {
  start: number;
  end: number;
  type: DetectorId;
  value: string;
}

export function redactText(
  input: string,
  options: {
    hmacKey: string;
    detectors: DetectorToggles;
    customPatterns: readonly CustomPattern[];
    budget?: { remaining: number };
  },
): { text: string; counts: RedactionCounts } {
  const budget = options.budget ?? { remaining: PRIVACY_LIMITS.scanBudget };
  if (!input || budget.remaining <= 0) return { text: input, counts: {} };
  const slice = input.length > PRIVACY_LIMITS.scanChars ? input.slice(0, PRIVACY_LIMITS.scanChars) : input;
  budget.remaining -= slice.length;
  const matches = collectMatches(slice, options.detectors, options.customPatterns);
  if (matches.length === 0) {
    return { text: input, counts: {} };
  }
  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  const chosen: Match[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start < cursor) continue;
    chosen.push(match);
    cursor = match.end;
    if (chosen.length >= PRIVACY_LIMITS.matchesPerString) break;
  }
  const counts: RedactionCounts = {};
  let out = '';
  let last = 0;
  for (const match of chosen) {
    out += slice.slice(last, match.start);
    out += placeholder(tokenType(match.type), match.value, options.hmacKey);
    last = match.end;
    counts[match.type] = (counts[match.type] ?? 0) + 1;
  }
  out += slice.slice(last);
  if (slice.length < input.length) out += input.slice(slice.length);
  return { text: out, counts };
}

function tokenType(type: DetectorId): string {
  switch (type) {
    case 'api_key':
      return 'API_KEY';
    case 'email':
      return 'EMAIL';
    case 'phone':
      return 'PHONE';
    case 'tw_id':
      return 'TW_ID';
    case 'credit_card':
      return 'CARD';
    case 'ipv4':
      return 'IPV4';
    case 'custom':
      return 'CUSTOM';
  }
}

function collectMatches(
  text: string,
  detectors: DetectorToggles,
  customPatterns: readonly CustomPattern[],
): Match[] {
  const matches: Match[] = [];
  if (detectors.api_key) collectApiKeys(text, matches);
  if (detectors.email) collectRegex(text, EMAIL_RE, 'email', matches);
  if (detectors.tw_id) collectTaiwanIds(text, matches);
  if (detectors.credit_card) collectCards(text, matches);
  if (detectors.phone) collectPhones(text, matches);
  if (detectors.ipv4) collectIpv4(text, matches);
  if (detectors.custom) collectCustom(text, customPatterns, matches);
  return matches;
}

const EMAIL_RE = /\b[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,24}\b/gi;
const OPENAI_RE = /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/g;
const ANTHROPIC_RE = /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g;
const GITHUB_RE = /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|ghu_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,}|ghr_[A-Za-z0-9]{20,})\b/g;
const AWS_RE = /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g;
const SLACK_RE = /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g;
const GOOGLE_RE = /\bAIza[0-9A-Za-z_-]{20,}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._\-+/=]{16,}\b/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const PEM_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const BSB_RE = /\bbsb_[A-Za-z0-9_-]{16,}\b/g;
const TW_ID_RE = /\b[A-Z][12]\d{8}\b/g;
const CARD_RE = /\b(?:\d[ -]*?){13,19}\b/g;
const PHONE_TW_RE = /(?<!\d)(?:\+?886[-\s]?)?0?9\d{2}[-\s]?\d{3}[-\s]?\d{3}(?!\d)/g;
const PHONE_INTL_RE = /(?<!\d)\+[1-9]\d{7,14}(?!\d)/g;
const IPV4_RE = /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g;

function collectApiKeys(text: string, matches: Match[]): void {
  collectRegex(text, PEM_RE, 'api_key', matches);
  collectRegex(text, ANTHROPIC_RE, 'api_key', matches);
  collectRegex(text, OPENAI_RE, 'api_key', matches);
  collectRegex(text, GITHUB_RE, 'api_key', matches);
  collectRegex(text, AWS_RE, 'api_key', matches);
  collectRegex(text, SLACK_RE, 'api_key', matches);
  collectRegex(text, GOOGLE_RE, 'api_key', matches);
  collectRegex(text, JWT_RE, 'api_key', matches);
  collectRegex(text, BEARER_RE, 'api_key', matches);
  collectRegex(text, BSB_RE, 'api_key', matches);
}

function collectRegex(text: string, regex: RegExp, type: DetectorId, matches: Match[]): void {
  regex.lastIndex = 0;
  let found: RegExpExecArray | null;
  let guard = 0;
  while ((found = regex.exec(text)) !== null) {
    guard += 1;
    if (guard > PRIVACY_LIMITS.matchesPerString) break;
    const value = found[0] ?? '';
    if (!value) {
      regex.lastIndex += 1;
      continue;
    }
    matches.push({ start: found.index, end: found.index + value.length, type, value });
  }
}

function collectTaiwanIds(text: string, matches: Match[]): void {
  TW_ID_RE.lastIndex = 0;
  let found: RegExpExecArray | null;
  while ((found = TW_ID_RE.exec(text)) !== null) {
    const value = found[0] ?? '';
    if (taiwanIdValid(value)) {
      matches.push({ start: found.index, end: found.index + value.length, type: 'tw_id', value });
    }
  }
}

const TW_LETTER: Record<string, number> = {
  A: 10, B: 11, C: 12, D: 13, E: 14, F: 15, G: 16, H: 17, I: 34, J: 18,
  K: 19, L: 20, M: 21, N: 22, O: 35, P: 23, Q: 24, R: 25, S: 26, T: 27,
  U: 28, V: 29, W: 32, X: 30, Y: 31, Z: 33,
};

export function taiwanIdValid(value: string): boolean {
  const id = value.trim().toUpperCase();
  if (!/^[A-Z][12]\d{8}$/.test(id)) return false;
  const mapped = TW_LETTER[id[0] ?? ''];
  if (!mapped) return false;
  const digits = [Math.floor(mapped / 10), mapped % 10, ...id.slice(1).split('').map((ch) => Number(ch))];
  const weights = [1, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1];
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) sum += (digits[i] ?? 0) * (weights[i] ?? 0);
  return sum % 10 === 0;
}

function collectCards(text: string, matches: Match[]): void {
  CARD_RE.lastIndex = 0;
  let found: RegExpExecArray | null;
  while ((found = CARD_RE.exec(text)) !== null) {
    const raw = found[0] ?? '';
    const digits = raw.replace(/[^\d]/g, '');
    if (digits.length < 13 || digits.length > 19) continue;
    if (/^(\d)\1+$/.test(digits)) continue;
    if (!luhnValid(digits)) continue;
    matches.push({ start: found.index, end: found.index + raw.length, type: 'credit_card', value: raw });
  }
}

export function luhnValid(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function collectPhones(text: string, matches: Match[]): void {
  collectRegex(text, PHONE_TW_RE, 'phone', matches);
  collectRegex(text, PHONE_INTL_RE, 'phone', matches);
}

function collectIpv4(text: string, matches: Match[]): void {
  collectRegex(text, IPV4_RE, 'ipv4', matches);
}

function collectCustom(text: string, patterns: readonly CustomPattern[], matches: Match[]): void {
  for (const pattern of patterns) {
    if (!pattern.enabled) continue;
    if (pattern.kind === 'keyword') {
      const needle = pattern.value;
      if (needle.length < 2) continue;
      const hay = text.toLowerCase();
      const find = needle.toLowerCase();
      let from = 0;
      let guard = 0;
      while (from < hay.length && guard < PRIVACY_LIMITS.matchesPerString) {
        const at = hay.indexOf(find, from);
        if (at < 0) break;
        matches.push({
          start: at,
          end: at + needle.length,
          type: 'custom',
          value: text.slice(at, at + needle.length),
        });
        from = at + Math.max(needle.length, 1);
        guard += 1;
      }
      continue;
    }
    try {
      for (const found of findSafeRegexMatches(pattern.value, text)) {
        matches.push({ start: found.start, end: found.end, type: 'custom', value: found.value });
      }
    } catch {
      continue;
    }
  }
}

export function addCounts(target: RedactionCounts, extra: RedactionCounts): void {
  for (const [key, value] of Object.entries(extra)) {
    if (!value) continue;
    const id = key as keyof RedactionCounts;
    target[id] = (target[id] ?? 0) + value;
  }
}

export function totalCounts(counts: RedactionCounts): number {
  return Object.values(counts).reduce((sum, value) => sum + (value ?? 0), 0);
}

export function redactUnknown(
  value: unknown,
  options: {
    hmacKey: string;
    detectors: DetectorToggles;
    customPatterns: readonly CustomPattern[];
    trustLevel: TrustLevel;
    tool?: string;
    budget?: { remaining: number };
  },
  depth = 0,
): { value: unknown; counts: RedactionCounts } {
  const counts: RedactionCounts = {};
  if (value == null || depth > 8) return { value, counts };
  if (typeof value === 'string') {
    const redacted = redactText(value, options);
    addCounts(counts, redacted.counts);
    return { value: redacted.text, counts };
  }
  if (typeof value !== 'object') return { value, counts };
  if (Array.isArray(value)) {
    const next = value.map((item) => {
      const redacted = redactUnknown(item, options, depth + 1);
      addCounts(counts, redacted.counts);
      return redacted.value;
    });
    return { value: next, counts };
  }
  const record = value as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) {
    if (options.trustLevel === 'untrusted' && shouldStripBrain(options.tool, key, record)) {
      next[key] = placeholder(key === 'content' ? 'BRAIN' : 'MEMORY', String(item ?? ''), options.hmacKey);
      counts[key === 'content' ? 'BRAIN' : 'MEMORY'] = (counts[key === 'content' ? 'BRAIN' : 'MEMORY'] ?? 0) + 1;
      continue;
    }
    const redacted = redactUnknown(item, options, depth + 1);
    addCounts(counts, redacted.counts);
    next[key] = redacted.value;
  }
  return { value: next, counts };
}

function shouldStripBrain(tool: string | undefined, key: string, record: Record<string, unknown>): boolean {
  if (key === 'value' && ('namespace' in record || 'key' in record) && record.pinned !== true) {
    return tool === 'memory_get' || tool === 'memory_search' || tool === 'memory_set' || 'pinned' in record;
  }
  if (key === 'content' && typeof record.slug === 'string' && record.locked !== true) {
    return tool === 'context_get' || tool === 'context_set' || 'locked' in record;
  }
  return false;
}

export function privacyStatusForBot(input: {
  enabled: boolean;
  trustLevel: TrustLevel;
}): {
  privacy_shield_enabled: boolean;
  trust_level: TrustLevel;
  content_may_be_redacted: boolean;
  notice: string;
} {
  const redacting = input.enabled && input.trustLevel !== 'local';
  return {
    privacy_shield_enabled: input.enabled,
    trust_level: input.trustLevel,
    content_may_be_redacted: redacting,
    notice: redacting
      ? 'Privacy Shield is on. Secrets and personal data in switchboard content may be replaced with stable [REDACTED:TYPE#hmac] tokens before you receive them. Tokens are not reversible. Ask a human if you need the original local record.'
      : input.trustLevel === 'local'
        ? 'This bot is marked local. When Privacy Shield is on, local bots still receive original content. Other bots may receive redacted content.'
        : 'Privacy Shield is off. Content is not redacted until an administrator enables it.',
  };
}
