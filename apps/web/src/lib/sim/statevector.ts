/** A tiny exact statevector simulator for up to a handful of qubits. Qubit 0 is the most significant bit in labels. */

export type Gate = "H" | "X" | "Z" | "S" | "T" | "CX";
export type Circuit = (Gate | null)[][]; // [qubit][column]

type C = { re: Float64Array; im: Float64Array };

function apply1(s: C, n: number, q: number, m: [[number, number, number, number], [number, number, number, number]]) {
  // m = [[a.re, a.im, b.re, b.im], [c.re, c.im, d.re, d.im]]
  const bit = 1 << (n - 1 - q);
  const [[ar, ai, br, bi], [cr, ci, dr, di]] = m;
  for (let i = 0; i < 1 << n; i++) {
    if (i & bit) continue;
    const j = i | bit;
    const xr = s.re[i], xi = s.im[i], yr = s.re[j], yi = s.im[j];
    s.re[i] = ar * xr - ai * xi + br * yr - bi * yi;
    s.im[i] = ar * xi + ai * xr + br * yi + bi * yr;
    s.re[j] = cr * xr - ci * xi + dr * yr - di * yi;
    s.im[j] = cr * xi + ci * xr + dr * yi + di * yr;
  }
}

const R = Math.SQRT1_2;
const MATS: Record<Exclude<Gate, "CX">, [[number, number, number, number], [number, number, number, number]]> = {
  H: [[R, 0, R, 0], [R, 0, -R, 0]],
  X: [[0, 0, 1, 0], [1, 0, 0, 0]],
  Z: [[1, 0, 0, 0], [0, 0, -1, 0]],
  S: [[1, 0, 0, 0], [0, 0, 0, 1]],
  T: [[1, 0, 0, 0], [0, 0, R, R]],
};

export function run(circuit: Circuit): Float64Array {
  const n = circuit.length;
  const s: C = { re: new Float64Array(1 << n), im: new Float64Array(1 << n) };
  s.re[0] = 1;
  const cols = Math.max(...circuit.map((r) => r.length));
  for (let c = 0; c < cols; c++) {
    for (let q = 0; q < n; q++) {
      const g = circuit[q][c];
      if (!g) continue;
      if (g === "CX") {
        if (q === 0) continue; // target needs a control above it
        const ctrl = 1 << (n - q); // qubit q-1
        const tgt = 1 << (n - 1 - q);
        for (let i = 0; i < 1 << n; i++) {
          if (i & ctrl && !(i & tgt)) {
            const j = i | tgt;
            [s.re[i], s.re[j]] = [s.re[j], s.re[i]];
            [s.im[i], s.im[j]] = [s.im[j], s.im[i]];
          }
        }
      } else apply1(s, n, q, MATS[g]);
    }
  }
  const p = new Float64Array(1 << n);
  for (let i = 0; i < p.length; i++) p[i] = s.re[i] ** 2 + s.im[i] ** 2;
  return p;
}

/** Sample `shots` outcomes from a probability vector with the given RNG. */
export function sample(p: Float64Array, shots: number, rnd: () => number = Math.random): number[] {
  const counts = new Array(p.length).fill(0);
  const cdf: number[] = [];
  let acc = 0;
  for (const x of p) cdf.push((acc += x));
  for (let k = 0; k < shots; k++) {
    const r = rnd() * acc;
    let i = 0;
    while (i < cdf.length - 1 && r >= cdf[i]) i++;
    counts[i]++;
  }
  return counts;
}

export function label(i: number, n: number) {
  return i.toString(2).padStart(n, "0");
}
