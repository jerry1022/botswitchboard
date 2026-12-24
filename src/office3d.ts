import { z } from 'zod';
import { deriveOffice, plainText, type OfficeSource } from './office.js';
import type { Approval, BotPublic } from './types.js';

const LIVE_WINDOW_MS = 5 * 60 * 1000;
const OFFICE3D_STATUSES = ['paused', 'waiting', 'working', 'online', 'idle', 'offline'] as const;

export type Office3DStatus = (typeof OFFICE3D_STATUSES)[number];

const office3dBotSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    vendor: z.string(),
    seat: z.number().int().nonnegative(),
    paused: z.boolean(),
    botPaused: z.boolean(),
    pausedReason: z.string().nullable(),
    waitingApproval: z.boolean(),
    pendingApprovals: z.number().int().nonnegative(),
    status: z.enum(OFFICE3D_STATUSES),
    lastSeenAt: z.string().nullable(),
    activity: z.enum(['working', 'idle']),
    taskTitle: z.string().nullable(),
    channels: z.array(z.string()),
    posts: z.array(
      z
        .object({
          id: z.string(),
          channel: z.string(),
          body: z.string(),
          createdAt: z.string(),
          direction: z.enum(['authored', 'mentioned']),
        })
        .strict(),
    ),
  })
  .strict();

const office3dSignalSchema = z
  .object({
    id: z.string(),
    kind: z.enum(['message', 'wake', 'handoff']),
    fromId: z.string().nullable(),
    toId: z.string().nullable(),
    target: z.enum(['bot', 'board', 'rack']),
    createdAt: z.string(),
    label: z.string(),
    alert: z.boolean(),
  })
  .strict();

export const office3dStateSchema = z
  .object({
    now: z.string(),
    demo: z.boolean(),
    killSwitchPaused: z.boolean(),
    pendingApprovals: z.number().int().nonnegative(),
    bots: z.array(office3dBotSchema),
    signals: z.array(office3dSignalSchema),
    channels: z.array(z.string()),
  })
  .strict();

export type Office3DState = z.infer<typeof office3dStateSchema>;
export type Office3DBot = z.infer<typeof office3dBotSchema>;

export interface Office3DSource extends OfficeSource {
  approvals: Approval[];
  channels: string[];
  killSwitchPaused: boolean;
}

function recentlyActive(iso: string | null, nowMs: number): boolean {
  if (!iso) return false;
  const at = Date.parse(iso);
  return Number.isFinite(at) && nowMs - at >= 0 && nowMs - at <= LIVE_WINDOW_MS;
}

function recentWake(botId: string, source: Office3DSource, nowMs: number): boolean {
  for (const wake of source.wakes) {
    if (wake.botId !== botId || wake.status !== 'sent') continue;
    const at = Date.parse(wake.createdAt);
    if (Number.isFinite(at) && nowMs - at >= 0 && nowMs - at <= LIVE_WINDOW_MS) return true;
  }
  return false;
}

export function mapOffice3DStatus(
  bot: Pick<BotPublic, 'id' | 'paused' | 'lastSeenAt'>,
  options: {
    nowMs: number;
    killSwitchPaused: boolean;
    waitingApproval: boolean;
    working: boolean;
    recentlyWoken: boolean;
  },
): Office3DStatus {
  if (bot.paused || options.killSwitchPaused) return 'paused';
  if (options.waitingApproval) return 'waiting';
  if (options.working) return 'working';
  if (recentlyActive(bot.lastSeenAt, options.nowMs) || options.recentlyWoken) return 'online';
  if (bot.lastSeenAt) return 'idle';
  return 'offline';
}

/**
 * Shape live switchboard state for the 3D office.
 * Status comes from pause, pending approvals, tasks, last-seen, and recent wakes.
 * Names and message bodies stay plain strings for textContent / fillText.
 */
export function deriveOffice3D(source: Office3DSource): Office3DState {
  const office = deriveOffice(source, { signalLimit: 12 });
  const nowMs = Date.parse(source.now);
  const clock = Number.isFinite(nowMs) ? nowMs : 0;
  const pendingByBot = new Map<string, number>();
  for (const approval of source.approvals) {
    if (approval.status !== 'pending') continue;
    pendingByBot.set(approval.botId, (pendingByBot.get(approval.botId) ?? 0) + 1);
  }
  const byId = new Map(source.bots.map((bot) => [bot.id, bot]));
  const bots = office.bots.map((item) => {
    const live = byId.get(item.id);
    const pending = pendingByBot.get(item.id) ?? 0;
    const channels = [...new Set(item.posts.map((post) => post.channel))];
    const status = mapOffice3DStatus(
      {
        id: item.id,
        paused: live?.paused === true,
        lastSeenAt: live?.lastSeenAt ?? item.lastSeenAt,
      },
      {
        nowMs: clock,
        killSwitchPaused: source.killSwitchPaused === true,
        waitingApproval: pending > 0,
        working: item.activity === 'working',
        recentlyWoken: recentWake(item.id, source, clock),
      },
    );
    return {
      id: item.id,
      name: item.name,
      vendor: item.vendor,
      seat: item.seat,
      paused: live?.paused === true || source.killSwitchPaused === true,
      botPaused: live?.paused === true,
      pausedReason: live?.pausedReason ? plainText(live.pausedReason, 200) : null,
      waitingApproval: pending > 0,
      pendingApprovals: pending,
      status,
      lastSeenAt: item.lastSeenAt,
      activity: item.activity,
      taskTitle: item.task ? item.task.title : null,
      channels,
      posts: item.posts,
    };
  });

  const handoffIds = new Set(
    source.wakes.filter((wake) => wake.reason === 'handoff').map((wake) => `wake:${plainText(wake.id, 80)}`),
  );
  const signals = office.signals.map((signal) => ({
    id: signal.id,
    kind: handoffIds.has(signal.id) ? ('handoff' as const) : signal.kind,
    fromId: signal.fromId,
    toId: signal.toId,
    target: signal.target,
    createdAt: signal.createdAt,
    label: signal.label,
    alert: signal.alert,
  }));

  const channels = source.channels.map((channel) => plainText(channel, 40)).filter(Boolean);
  const state: Office3DState = {
    now: office.now,
    demo: office.demo,
    killSwitchPaused: source.killSwitchPaused === true,
    pendingApprovals: [...pendingByBot.values()].reduce((sum, count) => sum + count, 0),
    bots,
    signals: signals.slice(0, 12),
    channels,
  };
  return office3dStateSchema.parse(state);
}
