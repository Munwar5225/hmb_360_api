import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { SeedSourceNotFoundError } from '../database.errors';

export interface EopIndependentCols {
  readonly dec25: number;
  readonly mar26: number;
  readonly jun26: number;
  readonly mstart: number;
  readonly lwd: number;
  readonly cur: number;
  readonly target: number;
  readonly sp_dec: number;
  readonly sp_aug: number;
  readonly ftm_sep: number;
  readonly ftm_oct: number;
  readonly ytd_sep: number;
  readonly ytd_oct: number;
}

export interface EopFullCols extends EopIndependentCols {
  readonly odc: number;
  readonly mtd: number;
  readonly ytd: number;
  readonly variance: number;
  readonly mtd_avg: number;
  readonly ytd_avg: number;
  readonly ytd_aug_avg: number;
}

export function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function deriveEopMovements(base: EopIndependentCols): EopFullCols {
  return {
    dec25: round2(base.dec25),
    mar26: round2(base.mar26),
    jun26: round2(base.jun26),
    mstart: round2(base.mstart),
    lwd: round2(base.lwd),
    cur: round2(base.cur),
    target: round2(base.target),
    odc: round2(base.cur - base.lwd),
    mtd: round2(base.cur - base.mstart),
    ytd: round2(base.cur - base.dec25),
    variance: round2(base.cur - base.target),
    sp_dec: round2(base.sp_dec),
    sp_aug: round2(base.sp_aug),
    ftm_sep: round2(base.ftm_sep),
    ftm_oct: round2(base.ftm_oct),
    ytd_sep: round2(base.ytd_sep),
    ytd_oct: round2(base.ytd_oct),
    mtd_avg: round2(base.ftm_oct - base.ftm_sep),
    ytd_avg: round2(base.ytd_oct - base.sp_dec),
    ytd_aug_avg: round2(base.ytd_oct - base.sp_aug),
  };
}

export function distributeExact(total: number, weights: readonly number[]): number[] {
  const count = weights.length;
  if (count === 0) {
    return [];
  }

  const targetTotal = round2(total);
  const weightSum = weights.reduce((acc, w) => acc + Math.max(0, w), 0);

  if (weightSum <= 0) {
    const equal = round2(targetTotal / count);
    const out = Array<number>(count).fill(equal);
    const allocated = out.reduce((acc, v) => acc + v, 0);
    const lastIdx = count - 1;
    out[lastIdx] = round2((out[lastIdx] ?? 0) + (targetTotal - allocated));
    return out;
  }

  const allocated = weights.map((w) => round2((targetTotal * Math.max(0, w)) / weightSum));
  const currentSum = round2(allocated.reduce((acc, v) => acc + v, 0));
  const residual = round2(targetTotal - currentSum);

  if (residual !== 0) {
    let pivotIndex = count - 1;
    let maxWeight = -1;
    for (let i = 0; i < count; i += 1) {
      const w = weights[i] ?? 0;
      if (w >= maxWeight) {
        maxWeight = w;
        pivotIndex = i;
      }
    }
    allocated[pivotIndex] = round2((allocated[pivotIndex] ?? 0) + residual);
  }

  return allocated;
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function readJsonFile<T>(filePath: string): T {
  if (!existsSync(filePath)) {
    throw new SeedSourceNotFoundError(filePath);
  }
  const raw = readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as T;
}

export function computeSeedSourceHash(
  schemaVersion: string,
  filePaths: readonly string[],
): string {
  const hash = createHash('sha256');
  hash.update(`schema:${schemaVersion}\n`, 'utf8');

  const sortedPaths = [...filePaths].sort((a, b) => a.localeCompare(b));
  for (const filePath of sortedPaths) {
    if (!existsSync(filePath)) {
      throw new SeedSourceNotFoundError(filePath);
    }
    const content = readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    hash.update(`file:${filePath}\n`, 'utf8');
    hash.update(content, 'utf8');
    hash.update('\n', 'utf8');
  }

  return hash.digest('hex');
}
