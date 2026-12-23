import { z } from 'zod';
import { ServiceError } from './errors.js';
import type { Store } from './store.js';
import { LIMITS } from './types.js';
import { normalizeBotId, normalizeChannel } from './validate.js';

export const CHANNEL_ACCESS_MODES = ['open', 'restricted'] as const;
export type ChannelAccessMode = (typeof CHANNEL_ACCESS_MODES)[number];

export const CHANNEL_MEMBER_ACCESS = ['read', 'write'] as const;
export type ChannelMemberAccess = (typeof CHANNEL_MEMBER_ACCESS)[number];

export interface ChannelAclMember {
  botId: string;
  access: ChannelMemberAccess;
}

export interface ChannelAcl {
  channel: string;
  mode: ChannelAccessMode;
  members: ChannelAclMember[];
  updatedAt: string;
}

export interface ChannelAccessFileEntry {
  channel: string;
  mode: ChannelAccessMode;
  members?: Array<{ botId: string; access: ChannelMemberAccess }>;
}

const memberSchema = z
  .object({
    botId: z.string().min(1).max(63),
    access: z.enum(CHANNEL_MEMBER_ACCESS),
  })
  .strict();

export const channelAccessWriteSchema = z
  .object({
    mode: z.enum(CHANNEL_ACCESS_MODES),
    members: z.array(memberSchema).max(LIMITS.channelAclMembers).optional(),
  })
  .strict();

export const channelAccessFileSchema = z
  .array(
    z
      .object({
        channel: z.string().min(1).max(40),
        mode: z.enum(CHANNEL_ACCESS_MODES),
        members: z.array(memberSchema).max(LIMITS.channelAclMembers).optional(),
      })
      .strict(),
  )
  .max(LIMITS.channelAclChannels);

export function isChannelAccessMode(value: string): value is ChannelAccessMode {
  return (CHANNEL_ACCESS_MODES as readonly string[]).includes(value);
}

export function isChannelMemberAccess(value: string): value is ChannelMemberAccess {
  return (CHANNEL_MEMBER_ACCESS as readonly string[]).includes(value);
}

export function normalizeAclMembers(
  members: Array<{ botId: string; access: ChannelMemberAccess }> | undefined,
): ChannelAclMember[] {
  if (!members || members.length === 0) return [];
  if (members.length > LIMITS.channelAclMembers) {
    throw new ServiceError('invalid_input', `At most ${LIMITS.channelAclMembers} channel members`, 400);
  }
  const seen = new Set<string>();
  const out: ChannelAclMember[] = [];
  for (const member of members) {
    const botId = normalizeBotId(member.botId);
    if (member.access !== 'read' && member.access !== 'write') {
      throw new ServiceError('invalid_input', 'Member access must be read or write', 400);
    }
    if (seen.has(botId)) {
      throw new ServiceError('invalid_input', `Duplicate channel member ${botId}`, 400);
    }
    seen.add(botId);
    out.push({ botId, access: member.access });
  }
  return out;
}

export function channelMode(store: Store, channel: string): ChannelAccessMode {
  const acl = store.getChannelAcl(channel);
  return acl?.mode === 'restricted' ? 'restricted' : 'open';
}

export function memberAccess(store: Store, channel: string, botId: string): ChannelMemberAccess | null {
  const acl = store.getChannelAcl(channel);
  if (!acl || acl.mode !== 'restricted') return null;
  return acl.members.find((member) => member.botId === botId)?.access ?? null;
}

/** Open channels keep the previous shared-board behaviour. Restricted channels require membership. */
export function botCanReadChannel(store: Store, botId: string, channel: string): boolean {
  if (channelMode(store, channel) === 'open') return true;
  return memberAccess(store, channel, botId) !== null;
}

export function botCanWriteChannel(store: Store, botId: string, channel: string): boolean {
  if (channelMode(store, channel) === 'open') return true;
  return memberAccess(store, channel, botId) === 'write';
}

export function listReadableChannels(store: Store, botId: string): string[] {
  return store.listKnownChannels().filter((channel) => botCanReadChannel(store, botId, channel));
}

export function parseChannelAccessFile(raw: unknown): ChannelAccessFileEntry[] {
  const parsed = channelAccessFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError('invalid_input', 'Invalid channelAccess config', 400);
  }
  const seen = new Set<string>();
  const out: ChannelAccessFileEntry[] = [];
  for (const entry of parsed.data) {
    const channel = normalizeChannel(entry.channel);
    if (seen.has(channel)) {
      throw new ServiceError('invalid_input', `Duplicate channelAccess entry ${channel}`, 400);
    }
    seen.add(channel);
    out.push({
      channel,
      mode: entry.mode,
      members: normalizeAclMembers(entry.members),
    });
  }
  return out;
}
