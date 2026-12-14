import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, toHex, vault, WrongPasswordError, SCRYPT_N } from '../src/index';

const meta = { account: '0x1111111111111111111111111111111111111111', chainId: 46630, vault: '0x00000000000000000000000000000000000000c1' };

describe('backup encryption (scrypt + AES-256-GCM)', () => {
  const M = new Uint8Array(32).map((_, i) => i * 7);

  it('round trip with reduced N (tests only) and JSON format', async () => {
    const f = await encrypt(M, 'correct horse', meta, { N: 1 << 10, allowWeakKdfForTests: true });
    expect(Object.keys(f).sort()).toEqual(['N', 'account', 'chainId', 'ct', 'iv', 'kdf', 'p', 'r', 'salt', 'v', 'vault'].sort());
    expect(f).toMatchObject({ v: 1, kdf: 'scrypt', N: 1024, r: 8, p: 1, ...meta });
    expect(f.salt).toMatch(/^0x[0-9a-f]{32}$/);
    expect(f.iv).toMatch(/^0x[0-9a-f]{24}$/);
    expect(f.ct).toMatch(/^0x[0-9a-f]{96}$/); // 32 + 16-byte tag
    const out = await decrypt(JSON.stringify(f), 'correct horse');
    expect(toHex(out.M)).toBe(toHex(M));
    expect(out).toMatchObject(meta);
    await expect(decrypt(f, 'wrong')).rejects.toBeInstanceOf(WrongPasswordError);
    const tampered = { ...f, ct: (f.ct.slice(0, -1) + (f.ct.endsWith('0') ? '1' : '0')) as `0x${string}` };
    await expect(decrypt(tampered, 'correct horse')).rejects.toBeInstanceOf(WrongPasswordError);
    // fresh salt / iv every time
    const g = await encrypt(M, 'correct horse', meta, { N: 1 << 10, allowWeakKdfForTests: true });
    expect(g.salt).not.toBe(f.salt);
    expect(g.iv).not.toBe(f.iv);
  });

  it('refuses weak N unless explicitly allowed for tests', async () => {
    await expect(encrypt(M, 'pw', meta, { N: 1 << 10 })).rejects.toThrow();
  });

  it('seal/open with a derived key (for persisted tree nodes)', async () => {
    const key = await vault.deriveKey('pw', new Uint8Array(16), { N: 1 << 10, r: 8, p: 1 });
    const data = new Uint8Array(2047 * 32).map((_, i) => i & 0xff);
    const s = await vault.seal(key, data);
    expect(toHex(await vault.open(key, s))).toBe(toHex(data));
  });

  it('real parameters N = 2^17, r = 8, p = 1', async () => {
    expect(SCRYPT_N).toBe(131072);
    const f = await encrypt(M, 'real pw', meta);
    expect(f.N).toBe(131072);
    const out = await decrypt(f, 'real pw');
    expect(toHex(out.M)).toBe(toHex(M));
  }, 120_000);
});
