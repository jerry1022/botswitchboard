import { csvCell } from './audit.js';
import { ServiceError } from './errors.js';
import { z } from 'zod';

/** BotSwitchboard cannot read provider meters. Every figure on this ledger is a bot claim. */
export const USAGE_SELF_REPORT_NOTICE =
  'Usage figures are self-reported by bots and are not verified by BotSwitchboard. They are not provider meter readings.';

export const USAGE_LIMITS = {
  tokensPerField: 10_000_000,
  costUsdPerReport: 10_000,
  costMicrosPerUsd: 1_000_000,
  model: 80,
  ref: 80,
  dailyTokensCapMax: 1_000_000_000,
  dailyCostUsdCapMax: 1_000_000,
  reportsPerBotPerHour: 120,
  export: 10_000,
  list: 200,
  botCaps: 256,
} as const;

const COST_PATTERN = /^(?:0|[1-9]\d{0,6})(?:\.\d{1,6})?$/;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._: /+-]{0,79}$/;
const REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const BOT_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;

export const USAGE_PERIODS = ['day', '7d'] as const;
export type UsagePeriod = (typeof USAGE_PERIODS)[number];

export interface UsageEvent {
  id: string;
  botId: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: string | null;
  costMicros: number | null;
  model: string | null;
  ref: string | null;
  createdAt: string;
  utcDay: string;
}

export interface UsageTotals {
  tokensIn: number;
  tokensOut: number;
  tokens: number;
  costUsd: string;
  costMicros: number;
  reports: number;
}

export interface UsageBotCap {
  dailyTokens: number | null;
  dailyCostUsd: string | null;
}

export interface UsageBudget {
  globalDailyTokens: number | null;
  globalDailyCostUsd: string | null;
  bots: Record<string, UsageBotCap>;
}

export const EMPTY_USAGE_BUDGET: UsageBudget = {
  globalDailyTokens: null,
  globalDailyCostUsd: null,
  bots: {},
};

export interface UsageCapStatus {
  botDailyTokens: number | null;
  botDailyCostUsd: string | null;
  globalDailyTokens: number | null;
  globalDailyCostUsd: string | null;
  botTokensUsed: number;
  botCostUsd: string;
  globalTokensUsed: number;
  globalCostUsd: string;
  botTokensCrossed: boolean;
  botCostCrossed: boolean;
  globalTokensCrossed: boolean;
  globalCostCrossed: boolean;
  crossed: boolean;
}

export interface UsageBotSummary {
  botId: string;
  name: string;
  paused: boolean;
  pausedReason: string | null;
  today: UsageTotals;
  last7d: UsageTotals;
  caps: UsageCapStatus;
}

export interface UsageDashboardSnapshot {
  notice: string;
  selfReported: true;
  utcDay: string;
  generatedAt: string;
  globalToday: UsageTotals;
  globalLast7d: UsageTotals;
  budget: UsageBudget;
  bots: UsageBotSummary[];
}

const optionalCost = z.union([z.number(), z.string()]).optional();

export const usageReportSchema = z
  .object({
    tokens_in: z.number().int().min(0).max(USAGE_LIMITS.tokensPerField),
    tokens_out: z.number().int().min(0).max(USAGE_LIMITS.tokensPerField),
    cost_usd: optionalCost,
    model: z.string().trim().max(USAGE_LIMITS.model).optional(),
    ref: z.string().trim().max(USAGE_LIMITS.ref).optional(),
  })
  .strict();

export const usageSummaryQuerySchema = z
  .object({
    period: z.enum(USAGE_PERIODS).optional(),
    bot_id: z.string().trim().max(63).optional(),
  })
  .strict();

const capTokens = z.union([z.number().int().min(1).max(USAGE_LIMITS.dailyTokensCapMax), z.null()]).optional();
const capCost = z.union([z.number(), z.string(), z.null()]).optional();

export const usageBudgetWriteSchema = z
  .object({
    globalDailyTokens: capTokens,
    globalDailyCostUsd: capCost,
    bots: z
      .record(
        z.string().regex(BOT_ID),
        z
          .object({
            dailyTokens: capTokens,
            dailyCostUsd: capCost,
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

export type UsageBudgetWrite = z.infer<typeof usageBudgetWriteSchema>;

export function utcDayFrom(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function utcDaysAgo(date: Date, days: number): string {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  copy.setUTCDate(copy.getUTCDate() - days);
  return copy.toISOString().slice(0, 10);
}

export function emptyTotals(): UsageTotals {
  return { tokensIn: 0, tokensOut: 0, tokens: 0, costUsd: '0', costMicros: 0, reports: 0 };
}

export function addTotals(left: UsageTotals, right: UsageTotals): UsageTotals {
  const costMicros = left.costMicros + right.costMicros;
  return {
    tokensIn: left.tokensIn + right.tokensIn,
    tokensOut: left.tokensOut + right.tokensOut,
    tokens: left.tokens + right.tokens,
    costMicros,
    costUsd: microsToCostUsd(costMicros),
    reports: left.reports + right.reports,
  };
}

export function totalsFromParts(tokensIn: number, tokensOut: number, costMicros: number, reports: number): UsageTotals {
  return {
    tokensIn,
    tokensOut,
    tokens: tokensIn + tokensOut,
    costMicros,
    costUsd: microsToCostUsd(costMicros),
    reports,
  };
}

export function parseTokens(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isFinite(value)) {
    throw new ServiceError('invalid_input', `${label} must be an integer`, 400);
  }
  if (value < 0) throw new ServiceError('invalid_input', `${label} cannot be negative`, 400);
  if (value > USAGE_LIMITS.tokensPerField) {
    throw new ServiceError('invalid_input', `${label} exceeds ${USAGE_LIMITS.tokensPerField}`, 400);
  }
  return value;
}

export function parseCostUsd(value: unknown, options?: { max?: number; allowNull?: boolean }): string | null {
  if (value === undefined) return null;
  if (value === null) {
    if (options?.allowNull) return null;
    throw new ServiceError('invalid_input', 'cost_usd cannot be null', 400);
  }
  const max = options?.max ?? USAGE_LIMITS.costUsdPerReport;
  let raw: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Number.isNaN(value)) {
      throw new ServiceError('invalid_input', 'cost_usd must be a finite number', 400);
    }
    if (value < 0) throw new ServiceError('invalid_input', 'cost_usd cannot be negative', 400);
    raw = stringifyFiniteCost(value);
  } else if (typeof value === 'string') {
    raw = value.trim();
    if (!raw) throw new ServiceError('invalid_input', 'cost_usd cannot be empty', 400);
  } else {
    throw new ServiceError('invalid_input', 'cost_usd must be a number or decimal string', 400);
  }
  if (!COST_PATTERN.test(raw)) {
    throw new ServiceError('invalid_input', 'cost_usd must be a non-negative decimal with at most 6 places', 400);
  }
  const micros = costUsdToMicros(raw);
  if (micros > Math.round(max * USAGE_LIMITS.costMicrosPerUsd)) {
    throw new ServiceError('invalid_input', `cost_usd exceeds ${max}`, 400);
  }
  return microsToCostUsd(micros);
}

function stringifyFiniteCost(value: number): string {
  if (Object.is(value, -0)) return '0';
  const asString = String(value);
  if (/e/i.test(asString)) {
    throw new ServiceError('invalid_input', 'cost_usd must be a plain decimal, not scientific notation', 400);
  }
  return asString;
}

export function costUsdToMicros(cost: string): number {
  const [wholeRaw, fracRaw = ''] = cost.split('.');
  const whole = Number(wholeRaw);
  if (!Number.isInteger(whole) || whole < 0) {
    throw new ServiceError('invalid_input', 'cost_usd is invalid', 400);
  }
  const frac = (fracRaw + '000000').slice(0, 6);
  const micros = whole * USAGE_LIMITS.costMicrosPerUsd + Number(frac);
  if (!Number.isSafeInteger(micros) || micros < 0) {
    throw new ServiceError('invalid_input', 'cost_usd is out of range', 400);
  }
  return micros;
}

export function microsToCostUsd(micros: number): string {
  if (!Number.isFinite(micros) || micros < 0) return '0';
  const whole = Math.floor(micros / USAGE_LIMITS.costMicrosPerUsd);
  const frac = String(micros % USAGE_LIMITS.costMicrosPerUsd).padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
}

export function parseOptionalLabel(value: unknown, label: 'model' | 'ref'): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ServiceError('invalid_input', `${label} must be a string`, 400);
  const trimmed = value.trim();
  if (!trimmed) return null;
  const max = label === 'model' ? USAGE_LIMITS.model : USAGE_LIMITS.ref;
  if (trimmed.length > max) throw new ServiceError('invalid_input', `${label} exceeds ${max} characters`, 400);
  const pattern = label === 'model' ? MODEL_PATTERN : REF_PATTERN;
  if (!pattern.test(trimmed)) {
    throw new ServiceError('invalid_input', `${label} contains unsupported characters`, 400);
  }
  return trimmed;
}

export function parseCapTokens(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isFinite(value)) {
    throw new ServiceError('invalid_input', `${label} must be an integer`, 400);
  }
  if (value < 1 || value > USAGE_LIMITS.dailyTokensCapMax) {
    throw new ServiceError('invalid_input', `${label} must be between 1 and ${USAGE_LIMITS.dailyTokensCapMax}`, 400);
  }
  return value;
}

export function parseUsageBudget(raw: unknown): UsageBudget {
  const parsed = usageBudgetWriteSchema.safeParse(raw ?? {});
  if (!parsed.success) throw new ServiceError('invalid_input', 'Invalid usage budget', 400);
  const bots: Record<string, UsageBotCap> = {};
  const entries = Object.entries(parsed.data.bots ?? {});
  if (entries.length > USAGE_LIMITS.botCaps) {
    throw new ServiceError('invalid_input', `At most ${USAGE_LIMITS.botCaps} per-bot caps`, 400);
  }
  for (const [botId, cap] of entries) {
    bots[botId] = {
      dailyTokens: parseCapTokens(cap.dailyTokens ?? null, `${botId} dailyTokens`),
      dailyCostUsd: parseCostUsd(cap.dailyCostUsd ?? null, {
        max: USAGE_LIMITS.dailyCostUsdCapMax,
        allowNull: true,
      }),
    };
    if (bots[botId]?.dailyCostUsd === '0') {
      throw new ServiceError('invalid_input', `${botId} dailyCostUsd must be greater than 0`, 400);
    }
  }
  const globalDailyCostUsd = parseCostUsd(parsed.data.globalDailyCostUsd ?? null, {
    max: USAGE_LIMITS.dailyCostUsdCapMax,
    allowNull: true,
  });
  if (globalDailyCostUsd === '0') {
    throw new ServiceError('invalid_input', 'globalDailyCostUsd must be greater than 0', 400);
  }
  return {
    globalDailyTokens: parseCapTokens(parsed.data.globalDailyTokens ?? null, 'globalDailyTokens'),
    globalDailyCostUsd,
    bots,
  };
}

export function mergeUsageBudget(current: UsageBudget, patch: UsageBudgetWrite): UsageBudget {
  const next: UsageBudget = {
    globalDailyTokens:
      patch.globalDailyTokens === undefined ? current.globalDailyTokens : parseCapTokens(patch.globalDailyTokens, 'globalDailyTokens'),
    globalDailyCostUsd:
      patch.globalDailyCostUsd === undefined
        ? current.globalDailyCostUsd
        : parseCostUsd(patch.globalDailyCostUsd, { max: USAGE_LIMITS.dailyCostUsdCapMax, allowNull: true }),
    bots: { ...current.bots },
  };
  if (next.globalDailyCostUsd === '0') {
    throw new ServiceError('invalid_input', 'globalDailyCostUsd must be greater than 0', 400);
  }
  if (patch.bots) {
    const ids = Object.keys(patch.bots);
    if (ids.length > USAGE_LIMITS.botCaps) {
      throw new ServiceError('invalid_input', `At most ${USAGE_LIMITS.botCaps} per-bot caps`, 400);
    }
    for (const botId of ids) {
      if (!BOT_ID.test(botId)) throw new ServiceError('invalid_input', 'Invalid bot id in usage budget', 400);
      const cap = patch.bots[botId];
      if (!cap) continue;
      const existing = next.bots[botId] ?? { dailyTokens: null, dailyCostUsd: null };
      const dailyTokens =
        cap.dailyTokens === undefined ? existing.dailyTokens : parseCapTokens(cap.dailyTokens, `${botId} dailyTokens`);
      const dailyCostUsd =
        cap.dailyCostUsd === undefined
          ? existing.dailyCostUsd
          : parseCostUsd(cap.dailyCostUsd, { max: USAGE_LIMITS.dailyCostUsdCapMax, allowNull: true });
      if (dailyCostUsd === '0') {
        throw new ServiceError('invalid_input', `${botId} dailyCostUsd must be greater than 0`, 400);
      }
      if (dailyTokens === null && dailyCostUsd === null) delete next.bots[botId];
      else next.bots[botId] = { dailyTokens, dailyCostUsd };
    }
  }
  return next;
}

export function evaluateCaps(input: {
  budget: UsageBudget;
  botId: string;
  botToday: UsageTotals;
  globalToday: UsageTotals;
}): UsageCapStatus {
  const botCap = input.budget.bots[input.botId] ?? { dailyTokens: null, dailyCostUsd: null };
  const botCostCapMicros = botCap.dailyCostUsd ? costUsdToMicros(botCap.dailyCostUsd) : null;
  const globalCostCapMicros = input.budget.globalDailyCostUsd ? costUsdToMicros(input.budget.globalDailyCostUsd) : null;
  const botTokensCrossed = botCap.dailyTokens !== null && input.botToday.tokens >= botCap.dailyTokens;
  const botCostCrossed = botCostCapMicros !== null && input.botToday.costMicros >= botCostCapMicros;
  const globalTokensCrossed =
    input.budget.globalDailyTokens !== null && input.globalToday.tokens >= input.budget.globalDailyTokens;
  const globalCostCrossed = globalCostCapMicros !== null && input.globalToday.costMicros >= globalCostCapMicros;
  return {
    botDailyTokens: botCap.dailyTokens,
    botDailyCostUsd: botCap.dailyCostUsd,
    globalDailyTokens: input.budget.globalDailyTokens,
    globalDailyCostUsd: input.budget.globalDailyCostUsd,
    botTokensUsed: input.botToday.tokens,
    botCostUsd: input.botToday.costUsd,
    globalTokensUsed: input.globalToday.tokens,
    globalCostUsd: input.globalToday.costUsd,
    botTokensCrossed,
    botCostCrossed,
    globalTokensCrossed,
    globalCostCrossed,
    crossed: botTokensCrossed || botCostCrossed || globalTokensCrossed || globalCostCrossed,
  };
}

export function crossedCapLabels(status: UsageCapStatus): string[] {
  const labels: string[] = [];
  if (status.botTokensCrossed) labels.push('bot_daily_tokens');
  if (status.botCostCrossed) labels.push('bot_daily_cost_usd');
  if (status.globalTokensCrossed) labels.push('global_daily_tokens');
  if (status.globalCostCrossed) labels.push('global_daily_cost_usd');
  return labels;
}

export function usageEventsToCsv(events: UsageEvent[]): string {
  const header = [
    'id',
    'created_at',
    'utc_day',
    'bot_id',
    'tokens_in',
    'tokens_out',
    'tokens_total',
    'cost_usd',
    'model',
    'ref',
    'self_reported',
  ];
  const lines = [header.map(csvCell).join(',')];
  for (const event of events) {
    lines.push(
      [
        event.id,
        event.createdAt,
        event.utcDay,
        event.botId,
        String(event.tokensIn),
        String(event.tokensOut),
        String(event.tokensIn + event.tokensOut),
        event.costUsd ?? '',
        event.model ?? '',
        event.ref ?? '',
        'true',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function usageSummaryToCsv(snapshot: UsageDashboardSnapshot): string {
  const header = [
    'bot_id',
    'name',
    'paused',
    'today_tokens',
    'today_cost_usd',
    'last7d_tokens',
    'last7d_cost_usd',
    'bot_daily_tokens_cap',
    'bot_daily_cost_usd_cap',
    'cap_crossed',
    'self_reported',
  ];
  const lines = [header.map(csvCell).join(',')];
  for (const bot of snapshot.bots) {
    lines.push(
      [
        bot.botId,
        bot.name,
        bot.paused ? 'true' : 'false',
        String(bot.today.tokens),
        bot.today.costUsd,
        String(bot.last7d.tokens),
        bot.last7d.costUsd,
        bot.caps.botDailyTokens === null ? '' : String(bot.caps.botDailyTokens),
        bot.caps.botDailyCostUsd ?? '',
        bot.caps.crossed ? 'true' : 'false',
        'true',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function budgetFromFile(raw: unknown): UsageBudget {
  if (raw === undefined) return { ...EMPTY_USAGE_BUDGET, bots: {} };
  return parseUsageBudget(raw);
}
