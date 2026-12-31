import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LANGS = ['en', 'zh-TW', 'zh-CN', 'ja', 'es'] as const;
const KEYS = [
  'viewPrivacy',
  'privacyTitle',
  'privacyHint',
  'privacyRefresh',
  'privacySave',
  'privacySettings',
  'privacyBots',
  'privacyPreview',
  'privacyPreviewHint',
  'privacyPreviewRun',
  'privacyCounts',
  'privacyNeedToken',
  'privacyEnabled',
  'privacyEnabledOff',
  'privacyDetectors',
  'privacyCustom',
  'privacyCustomHint',
  'privacySaved',
  'privacyTrustSaved',
  'trustLevel',
  'trust_local',
  'trust_cloud',
  'trust_untrusted',
  'detector_api_key',
  'detector_email',
  'detector_phone',
  'detector_tw_id',
  'detector_credit_card',
  'detector_ipv4',
  'detector_custom',
  'privacyNoCounts',
  'privacyLimitNote',
];

describe('privacy dashboard i18n', () => {
  it('ships Privacy Shield strings for every dashboard language', () => {
    const source = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/innerHTML/);
    for (const key of KEYS) {
      const matches = source.split(`"${key}"`).length - 1 + source.split(`${key}:`).length - 1;
      expect(matches, key).toBeGreaterThanOrEqual(LANGS.length);
    }
    expect(source).toContain('隱私護盾');
    expect(source).toContain('Privacy Shield');
  });
});
