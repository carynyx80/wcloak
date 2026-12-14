import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const katPath = (name: string) => fileURLToPath(new URL(`../../../kat/${name}`, import.meta.url));
export const loadKat = <T = any>(name: string): T => JSON.parse(readFileSync(katPath(name), 'utf8'));
