import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync(new URL('../.github/workflows/desktop-release.yml', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const readmeZh = readFileSync(new URL('../README.zh-TW.md', import.meta.url), 'utf8');
const desktopPackage = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>;
  build: {
    win: {
      target: Array<{ target: string; arch: string[] }>;
      icon: string;
      signAndEditExecutable: boolean;
      artifactName: string;
    };
    nsis: { oneClick: boolean; allowToChangeInstallationDirectory: boolean };
    linux: {
      target: Array<{ target: string; arch: string[] }>;
      category: string;
      icon: string;
      artifactName: string;
    };
    electronFuses: { resetAdHocDarwinSignature: boolean };
  };
};

describe('desktop release workflow', () => {
  it('builds macOS, Windows, and Linux artifacts and publishes only a draft', () => {
    expect(workflow).toContain('macos-26');
    expect(workflow).toContain('macos-26-intel');
    expect(workflow).toContain('windows-latest');
    expect(workflow).toContain('ubuntu-latest');
    expect(workflow).toContain('name: dmg (${{ matrix.arch }})');
    expect(workflow).toContain('name: win (x64)');
    expect(workflow).toContain('name: linux (x64)');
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
    expect(workflow).toContain('xvfb-run');
    expect(workflow).toContain('sqlite-check.mjs');
    expect(workflow).toContain('--no-sandbox');
    expect(workflow).toContain('--win nsis --x64');
    expect(workflow).toContain('--linux AppImage deb --x64');
    expect(workflow).toContain('BotSwitchboard-*.exe');
    expect(workflow).toContain('BotSwitchboard-*.AppImage');
    expect(workflow).toContain('BotSwitchboard-*.deb');
    expect(workflow).toContain('needs: [package, win, linux]');
    expect(workflow).toContain('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1');
    expect(workflow).toContain('actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce');
    expect(workflow).toContain('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9');
    expect(workflow).toContain('actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333');
    expect(workflow).not.toMatch(/uses: actions\/[a-z-]+@v\d/);
  });

  it('keeps contents: read on every build job', () => {
    const jobs = workflow.split(/^  [a-z-]+:$/m);
    const buildJobs = jobs.filter((job) => job.includes('runs-on:') && !job.includes('contents: write'));
    expect(buildJobs.length).toBeGreaterThanOrEqual(3);
    for (const job of buildJobs) {
      expect(job).toContain('contents: read');
    }
  });

  it('declares Windows NSIS and Linux AppImage/deb targets without new packaging tools', () => {
    expect(desktopPackage.scripts['pack:mac']).toContain('electron-builder --mac dmg');
    expect(desktopPackage.scripts['pack:win']).toContain('electron-builder --win nsis --x64');
    expect(desktopPackage.scripts['pack:linux']).toContain('electron-builder --linux AppImage deb --x64');
    expect(desktopPackage.build.win.target).toEqual([{ target: 'nsis', arch: ['x64'] }]);
    expect(desktopPackage.build.win.icon).toBe('build/icon.png');
    expect(desktopPackage.build.win.signAndEditExecutable).toBe(false);
    expect(desktopPackage.build.win.artifactName).toBe('BotSwitchboard-${version}-win-${arch}.${ext}');
    expect(desktopPackage.build.nsis.oneClick).toBe(false);
    expect(desktopPackage.build.nsis.allowToChangeInstallationDirectory).toBe(true);
    expect(desktopPackage.build.linux.target).toEqual([
      { target: 'AppImage', arch: ['x64'] },
      { target: 'deb', arch: ['x64'] },
    ]);
    expect(desktopPackage.build.linux.category).toBe('Development');
    expect(desktopPackage.build.linux.icon).toBe('build/icon.png');
    expect(desktopPackage.build.linux.artifactName).toBe('BotSwitchboard-${version}-linux-${arch}.${ext}');
    expect(desktopPackage.build.electronFuses.resetAdHocDarwinSignature).toBe(true);
  });

  it('documents unsigned Gatekeeper and SmartScreen steps in both languages and does not claim Homebrew', () => {
    expect(readme).toContain('System Settings → Privacy & Security');
    expect(readme).toContain('Open Anyway');
    expect(readme).toContain('More info');
    expect(readme).toContain('Run anyway');
    expect(readme).toContain('chmod +x');
    expect(readme).toContain('sudo dpkg -i');
    expect(readme).toContain('npx botswitchboard init');
    expect(readme).toContain('npx botswitchboard start');
    expect(readme.toLowerCase()).not.toContain('brew install');
    expect(readme).toContain('There is no Homebrew formula');
    expect(readmeZh).toContain('「系統設定」→「隱私權與安全性」');
    expect(readmeZh).toContain('強制打開');
    expect(readmeZh).toContain('其他資訊');
    expect(readmeZh).toContain('仍要執行');
    expect(readmeZh).toContain('chmod +x');
    expect(readmeZh).toContain('sudo dpkg -i');
    expect(readmeZh).toContain('npx botswitchboard init');
    expect(readmeZh).toContain('npx botswitchboard start');
    expect(readmeZh.toLowerCase()).not.toContain('brew install');
    expect(readmeZh).toContain('沒有 Homebrew');
  });
});
