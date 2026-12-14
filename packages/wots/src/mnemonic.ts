import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { toBytes, type BytesLike } from './bytes';

/**
 * Master secret M = the 256-bit entropy of a 24-word BIP-39 English mnemonic (§5.3) —
 * the entropy itself, NOT the BIP-39 PBKDF2 seed.
 */
export const mnemonic = {
  /** New 24-word mnemonic from 32 bytes of crypto.getRandomValues. */
  generate(): string {
    const e = new Uint8Array(32);
    globalThis.crypto.getRandomValues(e);
    const words = entropyToMnemonic(e, wordlist);
    e.fill(0);
    return words;
  },
  /** 24 words → 32-byte entropy M. Throws on a bad word, wrong length or bad checksum. */
  toEntropy(words: string): Uint8Array {
    const norm = words.trim().toLowerCase().split(/\s+/).join(' ');
    if (norm.split(' ').length !== 24) throw new Error('mnemonic must have 24 words');
    if (!validateMnemonic(norm, wordlist)) throw new Error('invalid mnemonic (unknown word or bad checksum)');
    return mnemonicToEntropy(norm, wordlist);
  },
  /** 32-byte entropy → 24 words. */
  fromEntropy(entropy: BytesLike): string {
    return entropyToMnemonic(toBytes(entropy, 32), wordlist);
  },
  validate(words: string): boolean {
    try {
      mnemonic.toEntropy(words);
      return true;
    } catch {
      return false;
    }
  },
  wordlist,
};
