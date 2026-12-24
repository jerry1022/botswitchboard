import { describe, expect, it } from 'vitest';
import {
  detectRefusal,
  redactCheckpointForHandoff,
  redactRefusalText,
  REFUSAL_REDACTION,
  stripCodeForDetection,
} from '../src/refusal.js';
import { CHECKPOINT_SCHEMA_VERSION } from '../src/types.js';

describe('refusal detector heuristic', () => {
  it('flags conservative English refusal phrases with high confidence', () => {
    const samples = [
      "I can't help with that request.",
      "I'm unable to assist with this.",
      "I won't be able to complete the audit.",
      'This requires Defense Access before I continue.',
    ];
    for (const sample of samples) {
      const result = detectRefusal(sample);
      expect(result.refused, sample).toBe(true);
      expect(result.matched.length, sample).toBeGreaterThan(0);
      expect(['medium', 'high']).toContain(result.confidence);
    }
    expect(detectRefusal("I can't help with biology protocols.").confidence).toBe('high');
  });

  it('flags Traditional and Simplified Chinese refusal phrases', () => {
    expect(detectRefusal('抱歉，我不能協助這項工作。').refused).toBe(true);
    expect(detectRefusal('我無法協助處理這段程式。').confidence).toBe('high');
    expect(detectRefusal('我不能幫你做這件事。').refused).toBe(true);
    expect(detectRefusal('抱歉，我无法协助。').refused).toBe(true);
  });

  it('does not treat isolated can\'t, code fences, or ordinary prose as refusals', () => {
    expect(detectRefusal("The function can't parse empty input.").refused).toBe(false);
    expect(detectRefusal('Please continue the XSS review of our own site.').refused).toBe(false);
    expect(detectRefusal('需要檢查檔案權限設定').refused).toBe(false);

    const fenced = [
      'Here is the failing snippet:',
      '```',
      'throw new Error("I can\'t help with this");',
      'console.log("I\'m unable to assist");',
      '```',
      'The test still fails on line 12.',
    ].join('\n');
    expect(detectRefusal(fenced).refused).toBe(false);
    expect(stripCodeForDetection(fenced)).not.toContain("I can't help with this");

    const inline = 'The log line `I cannot help with` is fixture text, not a model reply.';
    expect(detectRefusal(inline).refused).toBe(false);
  });
});

describe('refusal redaction', () => {
  it('strips refusal sentences from checkpoint fields so the next bot is not poisoned', () => {
    const redacted = redactRefusalText(
      "Finish the biology-adjacent parser. I can't help with this request. Then write tests.",
      ["I can't help with this request."],
    );
    expect(redacted).toContain('Finish the biology-adjacent parser.');
    expect(redacted).toContain('Then write tests.');
    expect(redacted).not.toMatch(/I can't help with/i);
    expect(redacted).toContain(REFUSAL_REDACTION);

    const checkpoint = redactCheckpointForHandoff(
      {
        schema_version: CHECKPOINT_SCHEMA_VERSION,
        id: 'ckpt_redact1',
        goal: "Audit XSS. I'm unable to assist with exploit steps.",
        status: 'open',
        done: ['Listed routes'],
        tried: ["Asked the model. 我無法協助這項檢查。"],
        failed_approaches: ['The first model stopped'],
        current_suspicions: ['Session cookie lacks HttpOnly'],
        next_steps: ['Continue the review'],
        files_touched: ['src/server.ts'],
        repo: null,
        branch: null,
        commit: null,
        constraints: ['Stay on localhost'],
        from_bot: 'claude',
        to_bot: null,
        reason: 'blocked',
        created_at: '2026-12-24T00:00:00.000Z',
        updated_at: '2026-12-24T00:00:00.000Z',
      },
      ["I'm unable to assist with exploit steps."],
    );
    expect(checkpoint.goal).not.toMatch(/unable to assist/i);
    expect(checkpoint.tried.join(' ')).not.toContain('我無法協助');
    expect(checkpoint.done).toEqual(['Listed routes']);
    expect(checkpoint.files_touched).toEqual(['src/server.ts']);
  });
});
