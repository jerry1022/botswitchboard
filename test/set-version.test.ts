import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { normalizeReleaseVersion, requestedReleaseVersion } from '../desktop/scripts/set-version.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const script = join(repo, 'desktop/scripts/set-version.mjs');
const workflow = readFileSync(join(repo, '.github/workflows/desktop-release.yml'), 'utf8');

describe('desktop release version', () => {
  it('accepts plain and v-prefixed semver and rejects invalid input', () => {
    expect(normalizeReleaseVersion('0.4.0')).toBe('0.4.0');
    expect(normalizeReleaseVersion('v0.4.0')).toBe('0.4.0');
    expect(normalizeReleaseVersion('  v0.4.0  ')).toBe('0.4.0');
    expect(normalizeReleaseVersion('1.2.3-beta.1')).toBe('1.2.3-beta.1');
    expect(normalizeReleaseVersion('v1.2.3-beta.1')).toBe('1.2.3-beta.1');
    expect(normalizeReleaseVersion('')).toBeNull();
    expect(normalizeReleaseVersion('v')).toBeNull();
    expect(normalizeReleaseVersion('vv0.4.0')).toBeNull();
    expect(normalizeReleaseVersion('0.4')).toBeNull();
    expect(normalizeReleaseVersion('latest')).toBeNull();
    expect(normalizeReleaseVersion('V0.4.0')).toBeNull();
  });

  it('reads a CLI argument first and otherwise falls back to GITHUB_REF_NAME', () => {
    expect(requestedReleaseVersion(['node', script, 'v0.4.0'], { GITHUB_REF_NAME: 'v9.9.9' })).toBe('v0.4.0');
    expect(requestedReleaseVersion(['node', script], { GITHUB_REF_NAME: 'v0.4.0' })).toBe('v0.4.0');
    expect(requestedReleaseVersion(['node', script], {})).toBe('');
  });

  it('rejects an invalid version without rewriting desktop/package.json', () => {
    const before = readFileSync(join(repo, 'desktop/package.json'), 'utf8');
    const result = spawnSync(process.execPath, [script, 'not-a-version'], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Version must look like 1.2.3');
    expect(readFileSync(join(repo, 'desktop/package.json'), 'utf8')).toBe(before);
  });

  it('sets the desktop version from the tag without shell parameter expansion', () => {
    expect(workflow.match(/node desktop\/scripts\/set-version\.mjs/g)).toHaveLength(3);
    expect(workflow).not.toContain('GITHUB_REF_NAME#v');
    expect(workflow).not.toContain('set-version.mjs "');
  });
});
