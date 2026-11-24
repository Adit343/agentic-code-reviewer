import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { acquireRepository, validateBranchName } from './acquisition';

let repo: string;
let mainSha: string;
let featureSha: string;
const dests: string[] = [];

const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const newDest = async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'acq-dest-'));
  dests.push(d);
  return d;
};
const read = (dir: string, file: string) => fs.readFile(path.join(dir, file), 'utf8').catch(() => null);

beforeAll(async () => {
  repo = await fs.mkdtemp(path.join(os.tmpdir(), 'acq-repo-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  await fs.writeFile(path.join(repo, 'app.js'), 'const branch = "main";\n');
  git('add', '-A');
  git('commit', '-qm', 'main commit');
  mainSha = git('rev-parse', 'HEAD');
  git('checkout', '-q', '-b', 'feature/login');
  await fs.writeFile(path.join(repo, 'app.js'), 'const branch = "feature";\n');
  await fs.writeFile(path.join(repo, 'login.js'), 'export const login = 1;\n');
  git('add', '-A');
  git('commit', '-qm', 'feature commit');
  featureSha = git('rev-parse', 'HEAD');
  git('checkout', '-q', 'main'); // the user is "on main" while asking to scan the feature branch
});

afterAll(async () => {
  await Promise.all([repo, ...dests].map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe('acquireRepository branch selection (local)', () => {
  it('scans the requested branch, not the one that is checked out', async () => {
    const dest = await newDest();
    const res = await acquireRepository(repo, 'local', undefined, dest, 'feature/login');
    expect(await read(dest, 'app.js')).toContain('"feature"');
    expect(await read(dest, 'login.js')).not.toBeNull();
    expect(res.branch).toBe('feature/login');
    expect(res.commitSha).toBe(featureSha);
    expect(res.parentSha).toBe(mainSha);
    // the user's working directory is untouched
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(await read(repo, 'app.js')).toContain('"main"');
  });

  it('with no branch, scans the checked-out folder and records the real commit', async () => {
    const dest = await newDest();
    const res = await acquireRepository(repo, 'local', undefined, dest);
    expect(await read(dest, 'app.js')).toContain('"main"');
    expect(res.branch).toBe('main');
    expect(res.commitSha).toBe(mainSha);
  });

  it('naming the current branch keeps uncommitted work in the scan', async () => {
    await fs.writeFile(path.join(repo, 'wip.js'), 'const wip = true;\n');
    try {
      const dest = await newDest();
      await acquireRepository(repo, 'local', undefined, dest, 'main');
      expect(await read(dest, 'wip.js')).not.toBeNull();
    } finally {
      await fs.rm(path.join(repo, 'wip.js'));
    }
  });

  it('lists available branches when the requested one does not exist', async () => {
    await expect(acquireRepository(repo, 'local', undefined, await newDest(), 'nope')).rejects.toThrow(/"nope" was not found.*feature\/login/);
  });

  it('rejects a commit that is not on the requested branch, and accepts one that is', async () => {
    await expect(acquireRepository(repo, 'local', featureSha, await newDest(), 'main')).rejects.toThrow(/not on branch "main"/);
    const dest = await newDest();
    const res = await acquireRepository(repo, 'local', mainSha, dest, 'feature/login');
    expect(await read(dest, 'app.js')).toContain('"main"'); // the older commit on that branch
    expect(res.commitSha).toBe(mainSha);
  });

  it('refuses a branch for a folder that is not a git repository', async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), 'acq-plain-'));
    dests.push(plain);
    await fs.writeFile(path.join(plain, 'a.js'), 'x');
    await expect(acquireRepository(plain, 'local', undefined, await newDest(), 'main')).rejects.toThrow(/not a git repository/);
  });

  it('rejects branch names that could be read as flags', async () => {
    expect(validateBranchName('feature/login')).toBe(true);
    expect(validateBranchName('--upload-pack=evil')).toBe(false);
    expect(validateBranchName('a..b')).toBe(false);
    await expect(acquireRepository(repo, 'local', undefined, await newDest(), '--upload-pack=evil')).rejects.toThrow(/Invalid branch name/);
  });
});
