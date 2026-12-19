import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('cross-model review playbooks', () => {
  it('ships bilingual copy-ready setup, prompts, and honest wake notes', () => {
    const en = readFileSync(new URL('../docs/playbooks/cross-model-review.md', import.meta.url), 'utf8');
    const zh = readFileSync(new URL('../docs/playbooks/cross-model-review.zh-TW.md', import.meta.url), 'utf8');

    for (const text of [en, zh]) {
      expect(text).toContain('claude mcp add --transport http botswitchboard');
      expect(text).toContain('[mcp_servers.botswitchboard]');
      expect(text).toContain('"httpUrl"');
      expect(text).toContain('gemini mcp add --transport http --scope user botswitchboard');
      expect(text).toContain('board_post');
      expect(text).toContain('task_create');
      expect(text).toContain('task_claim');
      expect(text).toContain('task_update');
      expect(text).toContain('memory_set');
      expect(text).toContain('memory_search');
      expect(text).toContain('maxHops');
      expect(text).toContain('blocked_hop_limit');
      expect(text).toContain('npm run demo');
      expect(text).not.toMatch(/https?:\/\/127\.0\.0\.1:\d+\/hooks\/(claude|codex|gemini)/);
    }

    expect(en).toContain('do not run a built-in inbound webhook server');
    expect(en).toContain('`maxHops` | `4`');
    expect(zh).toContain('沒有內建的傳入 webhook 伺服器');
    expect(zh).toContain('跨模型');
    expect(zh).not.toMatch(/服务器|默认|内存|软件|信息|视频/);
  });
});
