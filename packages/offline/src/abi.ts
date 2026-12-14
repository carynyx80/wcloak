import { bytesToHex, hexToBytes, keccak256 } from "./keccak";

const enc = new TextEncoder();

export function selector(signature: string): string {
  return bytesToHex(keccak256(enc.encode(signature)).slice(0, 4));
}

const word = (n: number | bigint) => BigInt(n).toString(16).padStart(64, "0");

/** calldata for verify(bytes32 digest, bytes32 root, uint32 leaf, bytes sig) */
export function encodeVerify(digest: string, root: string, leaf: number, sig: string): string {
  const d = hexToBytes(digest);
  const r = hexToBytes(root);
  const s = hexToBytes(sig);
  if (d.length !== 32 || r.length !== 32) throw new Error("digest and root must be 32 bytes");
  const tail = bytesToHex(s).slice(2).padEnd(Math.ceil(s.length / 32) * 64, "0");
  return (
    selector("verify(bytes32,bytes32,uint32,bytes)") +
    bytesToHex(d).slice(2) +
    bytesToHex(r).slice(2) +
    word(leaf) +
    word(128) +
    word(s.length) +
    tail
  );
}

/** Decode a single ABI bool return. Anything else is an error. */
export function decodeBool(ret: string): boolean {
  const b = hexToBytes(ret);
  if (b.length !== 32) throw new Error("unexpected return length");
  for (let i = 0; i < 31; i++) if (b[i] !== 0) throw new Error("not a bool");
  if (b[31] > 1) throw new Error("not a bool");
  return b[31] === 1;
}

/** keccak256 over code with the given byte ranges zeroed (immutable references). */
export function maskedCodeHash(code: string, ranges: { start: number; length: number }[]): string {
  const bytes = hexToBytes(code);
  for (const r of ranges) bytes.fill(0, r.start, r.start + r.length);
  return bytesToHex(keccak256(bytes));
}
