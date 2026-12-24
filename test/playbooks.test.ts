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

describe('checkpoint handoff playbooks', () => {
  it('ships bilingual quota-handoff steps, snippets, and the honest quota disclaimer', () => {
    const en = readFileSync(new URL('../docs/playbooks/checkpoint-handoff.md', import.meta.url), 'utf8');
    const zh = readFileSync(new URL('../docs/playbooks/checkpoint-handoff.zh-TW.md', import.meta.url), 'utf8');

    for (const text of [en, zh]) {
      expect(text).toContain('checkpoint_save');
      expect(text).toContain('checkpoint_handoff');
      expect(text).toContain('checkpoint_claim');
      expect(text).toContain('checkpoint_ack');
      expect(text).toContain('botswitchboard.checkpoint/v1');
      expect(text).toContain('AGENTS.md');
      expect(text).toContain('CLAUDE.md');
      expect(text).toContain('botswitchboard checkpoint export');
    }

    expect(en).toContain('cannot');
    expect(en).toContain('real-time quota');
    expect(en).toContain('untrusted cross-bot data');
    expect(zh).toContain('無法');
    expect(zh).toContain('即時用量');
    expect(zh).toContain('不可信任的跨機器人資料');
    expect(zh).not.toMatch(/服务器|默认|内存|软件|信息|视频/);
  });
});

describe('refusal handoff playbooks', () => {
  it('ships bilingual refusal-handoff steps, snippets, and the honest detector limits', () => {
    const en = readFileSync(new URL('../docs/playbooks/refusal-handoff.md', import.meta.url), 'utf8');
    const zh = readFileSync(new URL('../docs/playbooks/refusal-handoff.zh-TW.md', import.meta.url), 'utf8');

    for (const text of [en, zh]) {
      expect(text).toContain('refusal_report');
      expect(text).toContain('refusal_handoff');
      expect(text).toContain('refusal_list');
      expect(text).toContain('botswitchboard.checkpoint/v1');
      expect(text).toContain('timingSafeEqual');
      expect(text).toContain('refusal_reported');
      expect(text).toContain('refusal_handoff_created');
    }

    expect(en).toContain('cannot');
    expect(en).toContain('heuristic');
    expect(en).toContain('does not bypass any provider');
    expect(en).toContain('untrusted cross-bot data');
    expect(zh).toContain('無法');
    expect(zh).toContain('啟發式');
    expect(zh).toContain('不會繞過任何服務的安全政策');
    expect(zh).toContain('不可信任的跨機器人資料');
    expect(zh).not.toMatch(/服务器|默认|内存|软件|信息|视频/);
  });
});

describe('human alerts playbooks', () => {
  it('ships bilingual setup, verification, and the one-way notification limit', () => {
    const en = readFileSync(new URL('../docs/playbooks/human-alerts.md', import.meta.url), 'utf8');
    const zh = readFileSync(new URL('../docs/playbooks/human-alerts.zh-TW.md', import.meta.url), 'utf8');

    for (const text of [en, zh]) {
      expect(text).toContain('X-BotSwitchboard-Signature');
      expect(text).toContain('X-BotSwitchboard-Timestamp');
      expect(text).toContain('approval_requested');
      expect(text).toContain('circuit_breaker_tripped');
      expect(text).toContain('checkpoint_handoff_unclaimed');
      expect(text).toContain('audit_verify_failed');
      expect(text).toContain('localWebhookAllowlist');
      expect(text).toContain('timingSafeEqual');
    }

    expect(en).toContain('one-way');
    expect(en).toContain('untrusted_text');
    expect(zh).toContain('單向');
    expect(zh).toContain('不是指令');
    expect(zh).not.toMatch(/服务器|默认|内存|软件|信息|视频/);
  });
});
