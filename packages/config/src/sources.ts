/**
 * Every figure shown about quantum computing comes from here, with a primary
 * source and the date it was read. Entries without both fail the test suite.
 */
export type SourceEntry = {
  id: string;
  label: string;
  value: number;
  unit: string;
  kind: "estimate-physical" | "estimate-logical" | "machine" | "context";
  asOf: string;
  sourceUrl: string;
  sourceTitle: string;
  notes: string;
};

export const sources: SourceEntry[] = [
  {
    id: "webber-2022-1h",
    label: "Physical qubits to break one 256-bit elliptic-curve key in about 1 hour",
    value: 317_000_000,
    unit: "physical qubits",
    kind: "estimate-physical",
    asOf: "2022-01-25",
    sourceUrl: "https://doi.org/10.1116/5.0073075",
    sourceTitle:
      "Webber, Elfving, Weidt, Hensinger: The impact of hardware specifications on reaching quantum advantage in the fault tolerant regime (AVS Quantum Science 4, 013801, 2022)",
    notes:
      "Surface-code estimate for the Bitcoin curve (secp256k1), assuming a 1 µs code cycle and a 10⁻³ physical error rate. This is the fast, conservative end, where more qubits buy speed.",
  },
  {
    id: "webber-2022-1d",
    label: "Physical qubits to break one 256-bit elliptic-curve key in about 1 day",
    value: 13_000_000,
    unit: "physical qubits",
    kind: "estimate-physical",
    asOf: "2022-01-25",
    sourceUrl: "https://doi.org/10.1116/5.0073075",
    sourceTitle:
      "Webber, Elfving, Weidt, Hensinger: The impact of hardware specifications on reaching quantum advantage in the fault tolerant regime (AVS Quantum Science 4, 013801, 2022)",
    notes:
      "Same paper and hardware assumptions, with a 24-hour budget. Fewer qubits, more time. Newer circuit work may lower both figures.",
  },
  {
    id: "roetteler-2017-logical",
    label: "Logical (error-corrected) qubits for Shor's algorithm on a 256-bit prime-field curve",
    value: 2_330,
    unit: "logical qubits",
    kind: "estimate-logical",
    asOf: "2017-06-20",
    sourceUrl: "https://arxiv.org/abs/1706.06752",
    sourceTitle:
      "Roetteler, Naehrig, Svore, Lauter: Quantum resource estimates for computing elliptic curve discrete logarithms (ASIACRYPT 2017)",
    notes:
      "From the paper's bound of 9n + 2⌈log₂ n⌉ + 10 logical qubits for an n-bit prime field. Each logical qubit needs many physical qubits for error correction.",
  },
  {
    id: "ibm-condor-2023",
    label: "Qubits on IBM Condor, the largest superconducting processor IBM has announced",
    value: 1_121,
    unit: "physical qubits",
    kind: "machine",
    asOf: "2023-12-04",
    sourceUrl:
      "https://newsroom.ibm.com/2023-12-04-IBM-Debuts-Next-Generation-Quantum-Processor-IBM-Quantum-System-Two,-Extends-Roadmap-to-Advance-Era-of-Quantum-Utility",
    sourceTitle: "IBM Newsroom: IBM Debuts Next-Generation Quantum Processor & IBM Quantum System Two (2023-12-04)",
    notes:
      "Raw, noisy physical qubits, not error-corrected ones. We use it as the 'largest machine' reference because the source is primary and the count is exact.",
  },
  {
    id: "google-willow-2024",
    label: "Qubits on Google Willow, the chip that showed error rates falling as the code grew",
    value: 105,
    unit: "physical qubits",
    kind: "context",
    asOf: "2024-12-09",
    sourceUrl: "https://blog.google/technology/research/google-willow-quantum-chip/",
    sourceTitle: "Google: Meet Willow, our state-of-the-art quantum chip (2024-12-09)",
    notes:
      "Fewer qubits than Condor, but a milestone for error correction: larger surface codes produced lower logical error rates. Quality matters as much as count.",
  },
];

export function sourceById(id: string): SourceEntry {
  const s = sources.find((e) => e.id === id);
  if (!s) throw new Error(`unknown source ${id}`);
  return s;
}

/** The two physical-qubit estimates the Q-Day meter compares against the largest machine. */
export const qdayMeter = {
  conservative: "webber-2022-1h",
  recent: "webber-2022-1d",
  machine: "ibm-condor-2023",
} as const;
