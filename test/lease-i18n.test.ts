import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LANGS = ['en', 'zh-TW', 'zh-CN', 'ja', 'es'] as const;
const KEYS = [
  'viewLeases',
  'leasesTitle',
  'leasesHint',
  'leasesNotice',
  'leasesRefresh',
  'leasesTable',
  'leasesNeedToken',
  'leasesEmpty',
  'leasesHolder',
  'leasesPaths',
  'leasesWorkspace',
  'leasesExpires',
  'leasesNote',
  'leasesRelease',
  'leasesReleased',
];

describe('lease dashboard i18n', () => {
  it('ships File lease strings for every dashboard language', () => {
    const source = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/innerHTML/);
    for (const key of KEYS) {
      const matches = source.split(`"${key}"`).length - 1 + source.split(`${key}:`).length - 1;
      expect(matches, key).toBeGreaterThanOrEqual(LANGS.length);
    }
    expect(source).toContain('檔案租約');
    expect(source).toContain('Leases');
  });
});
