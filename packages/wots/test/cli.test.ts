import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeAbiParameters } from 'viem';
import { loadKat } from './kat-files';

const bin = fileURLToPath(new URL('../bin/sign.mjs', import.meta.url));
const py = fileURLToPath(new URL('../../wots-ref/sign_cli.py', import.meta.url));
const wots = loadKat('wots.json');
const c = wots.cases[3];
const lv = c.leaves[4];
const s = lv.sigs[3];

const common = ['--master', c.M, '--chain-id', String(c.chainId), '--vault', c.vault, `--epoch=${c.epoch}`, '--leaf', String(lv.leaf), '--digest', s.digest];
const run = (extra: string[]) => execFileSync('node', [bin, ...common, ...extra], { encoding: 'utf8' });

function hasPython(): boolean {
  try {
    execFileSync('python3', ['-c', 'import Crypto, eth_abi'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

describe('bin/sign.mjs', () => {
  it('abi output decodes to (root, sig) matching the KAT', () => {
    const out = run([]);
    expect(out).toMatch(/^0x[0-9a-f]+$/);
    const [root, sig] = decodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes' }], out as `0x${string}`);
    expect(root).toBe(c.root);
    expect(sig).toBe(s.sig);
  }, 60_000);
  it('json / sig / root / text formats and --sk-seed mode', () => {
    const j = JSON.parse(run(['--format', 'json']));
    expect(j).toMatchObject({ root: c.root, merkleRoot: c.merkleRoot, pubSeed: c.pubSeed, leaf: lv.leaf, digest: s.digest, sig: s.sig });
    expect(run(['--format', 'sig'])).toBe(s.sig);
    expect(run(['--format', 'root'])).toBe(c.root);
    expect(run(['--format', 'text'])).toBe(`${c.root}\n${s.sig}\n`);
    const viaSeeds = execFileSync(
      'node',
      [bin, '--sk-seed', c.skSeed, '--pub-seed', c.pubSeed, '--leaf', String(lv.leaf), '--digest', s.digest, '--format', 'sig'],
      { encoding: 'utf8' },
    );
    expect(viaSeeds).toBe(s.sig);
  }, 60_000);
  it('rejects bad input with non-zero exit', () => {
    expect(() => execFileSync('node', [bin, '--leaf', '1', '--digest', '0x00'], { stdio: 'pipe' })).toThrow();
    expect(() => execFileSync('node', [bin, ...common, '--leaf', '1024'], { stdio: 'pipe' })).toThrow();
  });
  it.runIf(hasPython())('Python sign_cli.py gives byte-identical output', () => {
    for (const fmt of ['abi', 'json', 'sig', 'root', 'text']) {
      const a = run(['--format', fmt]);
      const b = execFileSync('python3', [py, ...common, '--format', fmt], { encoding: 'utf8' });
      expect(fmt === 'json' ? JSON.parse(b) : b).toEqual(fmt === 'json' ? JSON.parse(a) : a);
    }
  }, 120_000);
});
