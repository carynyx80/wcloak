import { describe, expect, it } from 'vitest';
import { mnemonic, toHex } from '../src/index';

describe('mnemonic', () => {
  it('generate → toEntropy → fromEntropy round trip (24 words, 32 bytes)', () => {
    for (let i = 0; i < 20; i++) {
      const w = mnemonic.generate();
      expect(w.split(' ')).toHaveLength(24);
      const e = mnemonic.toEntropy(w);
      expect(e.length).toBe(32);
      expect(mnemonic.fromEntropy(e)).toBe(w);
    }
  });
  it('known vector: all-zero entropy', () => {
    const w = mnemonic.fromEntropy(new Uint8Array(32));
    expect(w).toBe(
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art',
    );
    expect(toHex(mnemonic.toEntropy(`  ${w.toUpperCase()}  `))).toBe(toHex(new Uint8Array(32)));
  });
  it('rejects bad checksum, wrong length and unknown words', () => {
    const w = mnemonic.fromEntropy(new Uint8Array(32)).split(' ');
    expect(() => mnemonic.toEntropy([...w.slice(0, 23), 'abandon'].join(' '))).toThrow();
    expect(() => mnemonic.toEntropy(w.slice(0, 12).join(' '))).toThrow();
    expect(() => mnemonic.toEntropy([...w.slice(0, 23), 'qcloakx'].join(' '))).toThrow();
    expect(mnemonic.validate(w.join(' '))).toBe(true);
    expect(mnemonic.validate('nope')).toBe(false);
  });
});
