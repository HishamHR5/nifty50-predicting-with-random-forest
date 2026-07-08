import { readFile, writeFile } from 'node:fs/promises';
import { RandomForestClassifier } from 'ml-random-forest';
import { FEATURE_NAMES, LABELS, N_ESTIMATORS, type Label } from './config.js';

export function encodeLabel(label: Label): number {
  return LABELS.indexOf(label);
}

export function decodeLabel(value: number): Label {
  const label = LABELS[value];
  if (!label) throw new Error(`Unknown label code: ${value}`);
  return label;
}

export function trainModel(X: number[][], y: number[]): RandomForestClassifier {
  const rf = new RandomForestClassifier({
    seed: 42,
    nEstimators: N_ESTIMATORS,
    treeOptions: { maxDepth: 8 },
  });
  rf.train(X, y);
  return rf;
}

/**
 * Per-row probabilities for every label (fraction of trees voting it),
 * normalized to sum to 1. Falls back to one-hot if the installed
 * ml-random-forest version lacks predictProbability.
 */
export function predictProbabilities(rf: RandomForestClassifier, X: number[][]): number[][] {
  try {
    const columns = LABELS.map((_, code) => {
      try {
        return rf.predictProbability(X, code);
      } catch {
        return X.map(() => 0);
      }
    });
    return X.map((_, i) => {
      const raw = columns.map((col) => col[i] ?? 0);
      const sum = raw.reduce((s, v) => s + v, 0);
      return sum > 0 ? raw.map((v) => v / sum) : raw;
    });
  } catch {
    const preds = rf.predict(X);
    return preds.map((p) => LABELS.map((_, code) => (code === p ? 1 : 0)));
  }
}

export interface ModelParams {
  targetPct: number;
  stopPct: number;
  horizon: number;
  maPeriod: number;
}

export interface SavedModel {
  trainedAt: string;
  labels: readonly string[];
  featureNames: readonly string[];
  params: ModelParams;
  rf: unknown;
}

export async function saveModel(
  path: string,
  rf: RandomForestClassifier,
  params: ModelParams,
): Promise<void> {
  const saved: SavedModel = {
    trainedAt: new Date().toISOString(),
    labels: LABELS,
    featureNames: FEATURE_NAMES,
    params,
    rf: rf.toJSON(),
  };
  await writeFile(path, JSON.stringify(saved), 'utf8');
}

export async function loadModel(
  path: string,
): Promise<{ rf: RandomForestClassifier; meta: SavedModel }> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch {
    throw new Error(`Could not read ${path}. Run \`npm run train\` first.`);
  }
  const meta = JSON.parse(raw) as SavedModel;
  return { rf: RandomForestClassifier.load(meta.rf), meta };
}
