import { scryptAsync } from '@noble/hashes/scrypt';
import { toBytes, toHex, type BytesLike, type Hex } from './bytes';

/** scrypt parameters mandated by §5.9. */
export const SCRYPT_N = 1 << 17;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;

/** Backup file (§5.9). Binary fields are lowercase 0x-hex. */
export interface BackupFile {
  v: 1;
  kdf: 'scrypt';
  N: number;
  r: number;
  p: number;
  /** 16 bytes */
  salt: Hex;
  /** 12 bytes (AES-GCM nonce) */
  iv: Hex;
  /** AES-256-GCM ciphertext ‖ 16-byte tag */
  ct: Hex;
  account: string;
  chainId: number;
  vault: string;
}

export interface BackupMeta {
  account: string;
  chainId: number;
  vault: string;
}

export interface KdfParams {
  N: number;
  r: number;
  p: number;
}

export interface EncryptOptions {
  /**
   * Override scrypt N. Production code must leave this unset (N = 2^17). Exists so tests can run fast;
   * values below 2^17 are only accepted when `allowWeakKdfForTests` is true.
   */
  N?: number;
  allowWeakKdfForTests?: boolean;
  onProgress?: (fraction: number) => void;
}

export class WrongPasswordError extends Error {
  constructor() {
    super('wrong password or corrupted backup');
    this.name = 'WrongPasswordError';
  }
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('WebCrypto (crypto.subtle) is not available');
  return s;
}

function rand(n: number): Uint8Array {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

// WebCrypto wants ArrayBuffer-backed views; copy to be safe across TS lib versions.
function buf(b: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(b.length);
  new Uint8Array(out).set(b);
  return out;
}

/** AES-256-GCM key from scrypt(password, salt, N, r, p). Not extractable. */
export async function deriveKey(
  password: string,
  salt: BytesLike,
  params: KdfParams = { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
  onProgress?: (fraction: number) => void,
): Promise<CryptoKey> {
  const raw = await scryptAsync(new TextEncoder().encode(password.normalize('NFKC')), toBytes(salt, 16), {
    N: params.N,
    r: params.r,
    p: params.p,
    dkLen: 32,
    maxmem: 2 ** 31,
    onProgress,
  });
  try {
    return await subtle().importKey('raw', buf(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  } finally {
    raw.fill(0);
  }
}

/** AES-GCM seal with a fresh 12-byte IV. Returns iv and ct (ciphertext ‖ tag). */
export async function seal(key: CryptoKey, plaintext: Uint8Array): Promise<{ iv: Hex; ct: Hex }> {
  const iv = rand(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: buf(iv) }, key, buf(plaintext)));
  return { iv: toHex(iv), ct: toHex(ct) };
}

/** AES-GCM open; throws WrongPasswordError on authentication failure. */
export async function open(key: CryptoKey, sealed: { iv: BytesLike; ct: BytesLike }): Promise<Uint8Array> {
  try {
    const pt = await subtle().decrypt(
      { name: 'AES-GCM', iv: buf(toBytes(sealed.iv, 12)) },
      key,
      buf(toBytes(sealed.ct)),
    );
    return new Uint8Array(pt);
  } catch {
    throw new WrongPasswordError();
  }
}

/** Encrypts the 32-byte master secret M into a backup file (§5.9). */
export async function encrypt(
  M: BytesLike,
  password: string,
  meta: BackupMeta,
  opts: EncryptOptions = {},
): Promise<BackupFile> {
  const m = toBytes(M, 32);
  const N = opts.N ?? SCRYPT_N;
  if (N !== SCRYPT_N && !opts.allowWeakKdfForTests) throw new Error('scrypt N must be 2^17');
  if (!Number.isInteger(Math.log2(N)) || N < 2) throw new Error('scrypt N must be a power of two');
  if (!password) throw new Error('empty password');
  const salt = rand(16);
  const key = await deriveKey(password, salt, { N, r: SCRYPT_R, p: SCRYPT_P }, opts.onProgress);
  const { iv, ct } = await seal(key, m);
  return {
    v: 1,
    kdf: 'scrypt',
    N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    salt: toHex(salt),
    iv,
    ct,
    account: meta.account,
    chainId: meta.chainId,
    vault: meta.vault,
  };
}

/** Decrypts a backup file. Returns M and the metadata. Throws WrongPasswordError. */
export async function decrypt(
  file: BackupFile | string,
  password: string,
  opts: { onProgress?: (fraction: number) => void } = {},
): Promise<{ M: Uint8Array } & BackupMeta> {
  const f: BackupFile = typeof file === 'string' ? JSON.parse(file) : file;
  if (f.v !== 1 || f.kdf !== 'scrypt') throw new Error('unsupported backup format');
  if (!Number.isInteger(f.N) || f.N < 2 || f.N > 1 << 22 || f.r !== SCRYPT_R || f.p !== SCRYPT_P) {
    throw new Error('unsupported scrypt parameters');
  }
  const key = await deriveKey(password, f.salt, { N: f.N, r: f.r, p: f.p }, opts.onProgress);
  const M = await open(key, f);
  if (M.length !== 32) throw new Error('backup does not contain a 32-byte master secret');
  return { M, account: f.account, chainId: f.chainId, vault: f.vault };
}

export const vault = { encrypt, decrypt, deriveKey, seal, open };
