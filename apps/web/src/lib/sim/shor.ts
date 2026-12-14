/** Classical walk-through of the order-finding step of Shor's algorithm. */

export function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return Math.abs(a);
}

export function powers(a: number, N: number, count: number): number[] {
  const out: number[] = [];
  let v = 1;
  for (let x = 0; x < count; x++) {
    out.push(v);
    v = (v * a) % N;
  }
  return out;
}

export function period(a: number, N: number): number {
  let v = a % N;
  for (let r = 1; r <= N; r++) {
    if (v === 1) return r;
    v = (v * a) % N;
  }
  return 0;
}

export type ShorResult =
  | { kind: "lucky"; factor: number }
  | { kind: "ok"; r: number; half: number; factors: [number, number] }
  | { kind: "fail"; r: number; reason: "odd" | "trivial" };

export function shor(a: number, N: number): ShorResult {
  const g = gcd(a, N);
  if (g !== 1) return { kind: "lucky", factor: g };
  const r = period(a, N);
  if (r % 2 === 1) return { kind: "fail", r, reason: "odd" };
  const half = powers(a, N, r / 2 + 1)[r / 2];
  if (half === N - 1) return { kind: "fail", r, reason: "trivial" };
  const f1 = gcd(half - 1, N);
  const f2 = gcd(half + 1, N);
  return { kind: "ok", r, half, factors: [f1, f2] };
}

/** Bases coprime or not, 2..N-2, for the picker. */
export function bases(N: number): number[] {
  return Array.from({ length: N - 3 }, (_, i) => i + 2);
}
