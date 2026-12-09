import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { assertLocalPathAllowed, assertPublicGitUrl, isPrivateAddress } from './access';

afterEach(() => vi.unstubAllEnvs());

describe('local paths', () => {
  it('are disabled in production unless configured', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOWED_LOCAL_ROOTS', '');
    await expect(assertLocalPathAllowed('/etc')).rejects.toThrow(/disabled/);
  });

  it('stay inside the allowed folders, even through symlinks', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'access-'));
    const allowed = path.join(base, 'allowed');
    await fs.mkdir(path.join(allowed, 'repo'), { recursive: true });
    await fs.symlink('/etc', path.join(allowed, 'escape'));
    vi.stubEnv('ALLOWED_LOCAL_ROOTS', allowed);

    await expect(assertLocalPathAllowed(path.join(allowed, 'repo'))).resolves.toContain('repo');
    await expect(assertLocalPathAllowed(path.join(allowed, 'escape'))).rejects.toThrow(/outside/);
    await expect(assertLocalPathAllowed(`${allowed}/../x`)).rejects.toThrow(/outside/);
    await fs.rm(base, { recursive: true });
  });
});

describe('remote URLs', () => {
  it.each(['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1'])('treats %s as private', (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it('allows public addresses', async () => {
    expect(isPrivateAddress('140.82.112.3')).toBe(false);
    await expect(assertPublicGitUrl('https://140.82.112.3/a/b.git')).resolves.toBeUndefined();
  });

  it.each(['http://github.com/a/b', 'git@github.com:a/b.git', 'file:///etc', 'https://user:token@github.com/a/b', 'https://127.0.0.1/x.git', 'https://[::1]/x.git', 'https://2130706433/x.git'])('rejects %s', async (url) => {
    await expect(assertPublicGitUrl(url)).rejects.toThrow();
  });
});
