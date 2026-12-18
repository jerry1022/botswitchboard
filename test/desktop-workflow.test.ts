import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync(new URL('../.github/workflows/desktop-release.yml', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const readmeZh = readFileSync(new URL('../README.zh-TW.md', import.meta.url), 'utf8');

describe('desktop release workflow', () => {
  it('uses the free macOS 26 runners and publishes only a draft', () => {
    expect(workflow).toContain('macos-26');
    expect(workflow).toContain('macos-26-intel');
    expect(workflow).not.toContain('macos-14');
    expect(workflow).not.toContain('macos-latest');
    expect(workflow).not.toMatch(/-large|-xlarge/);
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('tags:');
    expect(workflow).toContain('- "v*"');
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('contents: write');
    expect(workflow).toContain('--draft');
    expect(workflow).toContain('CSC_IDENTITY_AUTO_DISCOVERY');
    expect(workflow).toContain('--publish never');
    expect(workflow).toContain('SHA256SUMS.txt');
    expect(workflow).toContain('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1');
    expect(workflow).toContain('actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce');
    expect(workflow).toContain('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9');
    expect(workflow).toContain('actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333');
  });

  it('documents the unsigned Gatekeeper steps in both languages and does not claim Homebrew', () => {
    expect(readme).toContain('System Settings → Privacy & Security');
    expect(readme).toContain('Open Anyway');
    expect(readme).toContain('npx botswitchboard init');
    expect(readme).toContain('npx botswitchboard start');
    expect(readme.toLowerCase()).not.toContain('brew install');
    expect(readme).toContain('There is no Homebrew formula');
    expect(readmeZh).toContain('「系統設定」→「隱私權與安全性」');
    expect(readmeZh).toContain('強制打開');
    expect(readmeZh).toContain('npx botswitchboard init');
    expect(readmeZh).toContain('npx botswitchboard start');
    expect(readmeZh.toLowerCase()).not.toContain('brew install');
    expect(readmeZh).toContain('沒有 Homebrew');
  });
});
