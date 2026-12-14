#!/usr/bin/env node
// Opcode-aware scan of deployed bytecode for DELEGATECALL (0xf4) and SELFDESTRUCT (0xff) (spec section 7).
// Walks the runtime code instruction by instruction, skipping PUSH1..PUSH32 immediates, and stops at the CBOR
// metadata trailer (its length is the last two bytes of the code). A naive byte search would flag 0xf4/0xff bytes
// that are only PUSH data or metadata. Exit code 1 if a forbidden opcode is found in any contract.
//
// Usage: node script/check-opcodes.mjs [--code <0xhex>]... (default: every contract in src/ from out/)
//        node script/check-opcodes.mjs --rpc <url> --address <0x..>   (checks on-chain code via eth_getCode)
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FORBIDDEN = new Map([
  [0xf4, "DELEGATECALL"],
  [0xff, "SELFDESTRUCT"],
]);
// Also reported (informational): CALLCODE 0xf2 is a delegate-style call and is forbidden as well.
FORBIDDEN.set(0xf2, "CALLCODE");

export function stripMetadata(code) {
  if (code.length < 2) return code;
  const metaLen = (code[code.length - 2] << 8) | code[code.length - 1];
  const start = code.length - 2 - metaLen;
  // Solidity CBOR metadata starts with a map header 0xa1..0xa5 and contains "solc" / "ipfs" keys.
  if (metaLen > 0 && start >= 0 && code[start] >= 0xa1 && code[start] <= 0xa5) return code.subarray(0, start);
  return code;
}

export function scan(code) {
  const body = stripMetadata(code);
  const hits = [];
  let pc = 0;
  let instructions = 0;
  while (pc < body.length) {
    const op = body[pc];
    instructions++;
    if (FORBIDDEN.has(op)) hits.push({ pc, op, name: FORBIDDEN.get(op) });
    if (op >= 0x60 && op <= 0x7f) pc += op - 0x5f; // PUSH1..PUSH32 immediates
    pc++;
  }
  return { hits, instructions, codeBytes: code.length, scannedBytes: body.length };
}

function hexToBytes(hex) {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (h.length % 2 !== 0 || /[^0-9a-fA-F]/.test(h)) throw new Error("bad hex");
  return Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));
}

function srcContracts() {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name));
      else if (e.name.endsWith(".sol")) out.push(e.name);
    }
  };
  walk(join(root, "src"));
  const res = [];
  for (const file of out) {
    const dir = join(root, "out", file);
    if (!existsSync(dir)) throw new Error(`missing artifacts for ${file}; run forge build`);
    for (const j of readdirSync(dir)) {
      const a = JSON.parse(readFileSync(join(dir, j), "utf8"));
      const code = a.deployedBytecode?.object;
      if (code && code !== "0x") res.push({ name: `${file}:${j.replace(/\.json$/, "")}`, code });
    }
  }
  return res;
}

async function main() {
  const argv = process.argv.slice(2);
  const targets = [];
  const rpcI = argv.indexOf("--rpc");
  if (rpcI >= 0) {
    const rpc = argv[rpcI + 1];
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] !== "--address") continue;
      const address = argv[i + 1];
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getCode", params: [address, "latest"] }),
      });
      const { result } = await res.json();
      targets.push({ name: address, code: result });
    }
  } else {
    for (let i = 0; i < argv.length; i++) if (argv[i] === "--code") targets.push({ name: `arg${i}`, code: argv[i + 1] });
    if (targets.length === 0) targets.push(...srcContracts());
  }
  let bad = 0;
  for (const t of targets) {
    const r = scan(hexToBytes(t.code));
    const status = r.hits.length ? "FAIL" : "ok  ";
    console.log(`${status} ${t.name}: ${r.instructions} instructions, ${r.scannedBytes}/${r.codeBytes} bytes scanned`);
    for (const h of r.hits) console.log(`     ${h.name} (0x${h.op.toString(16)}) at pc ${h.pc}`);
    if (r.hits.length) bad++;
  }
  if (targets.length === 0) throw new Error("nothing to check");
  if (bad) {
    console.error(`${bad} contract(s) contain forbidden opcodes`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err.message ?? err);
    process.exit(1);
  });
}
