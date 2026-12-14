#!/usr/bin/env node
// Qcloak WOTS+ signer CLI (TypeScript implementation). Mirrors packages/wots-ref/sign_cli.py exactly:
//   node packages/wots/bin/sign.mjs (--master <hex32> --chain-id <int> --vault <hex20> [--epoch <int>]
//                                   | --sk-seed <hex32> --pub-seed <hex32>)
//                                   --leaf <0..1023> --digest <hex32> [--format abi|json|text|sig|root] [--no-cache]
// Test tooling: trees are cached UNENCRYPTED in packages/wots/.cache (or $QCLOAK_TREE_CACHE). Never use real secrets.
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { tsImport } from 'tsx/esm/api';

const here = dirname(fileURLToPath(import.meta.url));
const W = await tsImport('../src/index.ts', import.meta.url);
const { encodeAbiParameters } = await import('viem');

function die(msg) {
  process.stderr.write(msg + '\n');
  process.exit(2);
}
function hexBytes(s, n, name) {
  if (typeof s !== 'string') die(`${name}: missing`);
  const h = s.startsWith('0x') || s.startsWith('0X') ? s.slice(2) : s;
  if (!/^[0-9a-fA-F]*$/.test(h) || h.length % 2) die(`${name}: not hex`);
  if (h.length !== 2 * n) die(`${name}: expected ${n} bytes, got ${h.length / 2}`);
  return W.toBytes('0x' + h);
}
function int(s, name) {
  if (s === undefined) return undefined;
  try {
    const v = BigInt(s);
    if (v < 0n) throw 0;
    return v;
  } catch {
    die(`${name}: not an integer`);
  }
}

let args;
try {
  args = parseArgs({
    options: {
      master: { type: 'string' },
      'chain-id': { type: 'string' },
      vault: { type: 'string' },
      epoch: { type: 'string', default: '0' },
      'sk-seed': { type: 'string' },
      'pub-seed': { type: 'string' },
      leaf: { type: 'string' },
      digest: { type: 'string' },
      format: { type: 'string', default: 'abi' },
      'no-cache': { type: 'boolean', default: false },
    },
    strict: true,
  }).values;
} catch (e) {
  die(String(e.message ?? e));
}

let seeds;
if (args.master !== undefined) {
  if (args['chain-id'] === undefined || args.vault === undefined) die('--master requires --chain-id and --vault');
  seeds = W.deriveSeeds(
    hexBytes(args.master, 32, 'master'),
    int(args['chain-id'], 'chain-id'),
    hexBytes(args.vault, 20, 'vault'),
    Number(int(args.epoch, 'epoch')),
  );
} else if (args['sk-seed'] !== undefined && args['pub-seed'] !== undefined) {
  seeds = { skSeed: hexBytes(args['sk-seed'], 32, 'sk-seed'), pubSeed: hexBytes(args['pub-seed'], 32, 'pub-seed') };
} else die('give --master/--chain-id/--vault[/--epoch] or --sk-seed/--pub-seed');

if (args.leaf === undefined) die('--leaf is required');
const leaf = Number(int(args.leaf, 'leaf'));
if (!(leaf >= 0 && leaf < 1024)) die('leaf out of range 0..1023');
const digest = hexBytes(args.digest, 32, 'digest');
if (!['abi', 'json', 'text', 'sig', 'root'].includes(args.format)) die('--format must be abi|json|text|sig|root');

function loadOrBuild() {
  const dir = process.env.QCLOAK_TREE_CACHE ?? join(here, '..', '.cache');
  const key = W.toHex(W.H(seeds.skSeed, seeds.pubSeed)).slice(2);
  const file = join(dir, `tree-${key}.bin`);
  if (!args['no-cache'] && existsSync(file)) {
    const nodes = new Uint8Array(readFileSync(file));
    if (nodes.length === 2047 * 32) return W.treeFromNodes(seeds.pubSeed, nodes);
  }
  const tree = W.buildTree(seeds);
  if (!args['no-cache']) {
    try {
      mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, tree.nodes);
      renameSync(tmp, file);
    } catch {}
  }
  return tree;
}

const tree = loadOrBuild();
const sig = W.sign(tree, seeds.skSeed, leaf, digest);
if (!W.verify(digest, tree.root, leaf, sig)) die('internal error: signature does not verify (corrupt cache?)');
const root = W.toHex(tree.root);
let out;
switch (args.format) {
  case 'abi':
    out = encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes' }], [root, W.toHex(sig)]);
    break;
  case 'json':
    out =
      JSON.stringify({
        root,
        merkleRoot: W.toHex(tree.merkleRoot),
        pubSeed: W.toHex(tree.pubSeed),
        leaf,
        digest: W.toHex(digest),
        sig: W.toHex(sig),
      }) + '\n';
    break;
  case 'text':
    out = `${root}\n${W.toHex(sig)}\n`;
    break;
  case 'sig':
    out = W.toHex(sig);
    break;
  default:
    out = root;
}
process.stdout.write(out);
