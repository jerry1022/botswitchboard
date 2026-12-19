export interface BotCredential {
  id: string;
  name: string;
  token: string;
}

/** Public demo tokens from src/seed.ts. Tests fail if those constants drift. */
export const DEMO_BOT_CREDENTIALS: readonly BotCredential[] = [
  { id: 'claude', name: 'Claude Code', token: 'demo_claude_code' },
  { id: 'codex', name: 'Codex', token: 'demo_codex' },
  { id: 'gemini', name: 'Gemini CLI', token: 'demo_gemini_cli' },
];

export function credentialsFromConfig(parsed: unknown): BotCredential[] {
  if (!parsed || typeof parsed !== 'object') return [];
  const bots = (parsed as { bots?: unknown }).bots;
  if (!Array.isArray(bots)) return [];
  const out: BotCredential[] = [];
  for (const bot of bots) {
    if (!bot || typeof bot !== 'object') continue;
    const record = bot as { id?: unknown; name?: unknown; token?: unknown };
    if (typeof record.id !== 'string' || typeof record.name !== 'string' || typeof record.token !== 'string') continue;
    if (!record.id || !record.name || !record.token) continue;
    out.push({ id: record.id, name: record.name, token: record.token });
  }
  return out;
}

/** Menu labels. The token itself is never part of the label. */
export function credentialLabels(bots: readonly { id: string; name: string }[]): { id: string; label: string }[] {
  const counts = new Map<string, number>();
  for (const bot of bots) counts.set(bot.name, (counts.get(bot.name) ?? 0) + 1);
  return bots.map((bot) => ({
    id: bot.id,
    label: (counts.get(bot.name) ?? 0) > 1 ? `${bot.name} (${bot.id})` : bot.name,
  }));
}
