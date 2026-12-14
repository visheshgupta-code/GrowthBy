import { perShare } from "./model";
import type { Input, SolveMode } from "./schema";

export const bounds: Record<SolveMode, readonly [number, number]> = {
  growth: [-0.6, 1.5],
  margin: [-0.5, 0.8],
  salesToCapital: [0.15, 20],
  terminalRoic: [0.01, 1],
};
const STEPS = 96;

export function solveRoots(
  f: (x: number) => number,
  lower: number,
  upper: number,
  tolerance: number,
) {
  let iterations = 0,
    newtonSteps = 0,
    bisectionSteps = 0;
  const roots: number[] = [];
  const record = (x: number) => {
    if (
      Math.abs(f(x)) <= tolerance &&
      !roots.some((r) => Math.abs(r - x) < 1e-7)
    )
      roots.push(x);
  };
  const derivative = (x: number) => {
    const h = Math.max(1e-7, Math.abs(x) * 1e-6);
    const hi = Math.min(upper, x + h),
      lo = Math.max(lower, x - h);
    return (f(hi) - f(lo)) / (hi - lo);
  };
  function bracket(lo: number, hi: number, fa: number, fb: number) {
    if (Math.sign(fa) === Math.sign(fb) || fa === 0 || fb === 0) return;
    let x = (lo + hi) / 2;
    for (let i = 0; i < 85; i++) {
      iterations++;
      const fx = f(x);
      if (Math.abs(fx) <= tolerance) {
        record(x);
        return;
      }
      if (Math.sign(fx) === Math.sign(fa)) {
        lo = x;
        fa = fx;
      } else {
        hi = x;
      }
      if ((lo + hi) / 2 === lo || (lo + hi) / 2 === hi) return;
      const d = derivative(x);
      const candidate = x - fx / d;
      const guard = 0.05 * (hi - lo);
      if (
        Number.isFinite(candidate) &&
        candidate > lo + guard &&
        candidate < hi - guard
      ) {
        x = candidate;
        newtonSteps++;
      } else {
        x = (lo + hi) / 2;
        bisectionSteps++;
      }
    }
  }

  const xs = Array.from(
    { length: STEPS + 1 },
    (_, i) => lower + ((upper - lower) * i) / STEPS,
  );
  const ys = xs.map(f);
  const isFlat = Math.max(...ys) - Math.min(...ys) <= tolerance;
  if (isFlat)
    return {
      roots,
      iterations,
      newtonSteps,
      bisectionSteps,
      isFlat,
      flatMatches: Math.abs(ys[0]) <= tolerance,
      sampleMin: Math.min(...ys),
      sampleMax: Math.max(...ys),
    };
  const extra: number[] = [];
  for (let i = 1; i < STEPS; i++) {
    const prev = ys[i] - ys[i - 1],
      next = ys[i + 1] - ys[i];
    if ((prev < 0 && next > 0) || (prev > 0 && next < 0)) {
      const sign = prev < 0 ? 1 : -1;
      let lo = xs[i - 1],
        hi = xs[i + 1];
      for (let j = 0; j < 42; j++) {
        const m1 = (2 * lo + hi) / 3,
          m2 = (lo + 2 * hi) / 3;
        if (sign * f(m1) < sign * f(m2)) hi = m2;
        else lo = m1;
      }
      extra.push((lo + hi) / 2);
    }
  }
  const segments = [...xs, ...extra].sort((a, b) => a - b);
  let prev = segments[0],
    fa = f(prev),
    sampleMin = fa,
    sampleMax = fa;
  record(prev);
  for (const x of segments.slice(1)) {
    const fb = f(x);
    sampleMin = Math.min(sampleMin, fb);
    sampleMax = Math.max(sampleMax, fb);
    record(x);
    if (Math.abs(fa) > tolerance && Math.abs(fb) > tolerance)
      bracket(prev, x, fa, fb);
    prev = x;
    fa = fb;
  }
  return {
    roots: roots.sort((a, b) => a - b),
    iterations,
    newtonSteps,
    bisectionSteps,
    isFlat,
    flatMatches: false,
    sampleMin,
    sampleMax,
  };
}

export function invert(input: Input) {
  const key = input.solveFor;
  const [min, max] = bounds[key];
  const lower =
    key === "terminalRoic"
      ? Math.max(min, input.assumptions.terminalGrowth)
      : min;
  const price = input.company.price;
  const tolerance = Math.max(1e-7, price * 1e-10);
  const f = (value: number) =>
    perShare({
      ...input,
      assumptions: { ...input.assumptions, [key]: value },
    }) - price;
  const stats = solveRoots(f, lower, max, tolerance);
  const value = stats.roots.length === 1 ? stats.roots[0] : null;
  const status:
    "indeterminate" | "insensitive" | "multiple" | "unattainable" | "solved" =
    stats.isFlat
      ? stats.flatMatches
        ? "indeterminate"
        : "insensitive"
      : stats.roots.length > 1
        ? "multiple"
        : value === null
          ? "unattainable"
          : "solved";
  return {
    ...stats,
    status,
    value,
    residual: value !== null ? f(value) : null,
    lower,
    upper: max,
    minPrice: stats.sampleMin + price,
    maxPrice: stats.sampleMax + price,
  };
}
