import { LABELS } from './config.js';

export interface ClassStats {
  precision: number | null; // null when the class was never predicted
  recall: number | null; // null when the class never occurred
  support: number; // actual occurrences in the test set
  predicted: number; // times the model predicted this class
}

export interface Evaluation {
  accuracy: number;
  /** confusion[actual][predicted], indexed by label code. */
  confusion: number[][];
  perClass: Record<string, ClassStats>;
}

export function evaluate(actual: number[], predicted: number[]): Evaluation {
  const k = LABELS.length;
  const confusion: number[][] = Array.from({ length: k }, () => Array<number>(k).fill(0));
  let correct = 0;
  for (let i = 0; i < actual.length; i++) {
    const a = actual[i] as number;
    const p = predicted[i] as number;
    (confusion[a] as number[])[p] = ((confusion[a] as number[])[p] as number) + 1;
    if (a === p) correct++;
  }

  const perClass: Record<string, ClassStats> = {};
  for (let c = 0; c < k; c++) {
    const tp = (confusion[c] as number[])[c] as number;
    const support = (confusion[c] as number[]).reduce((s, v) => s + v, 0);
    const predictedCount = confusion.reduce((s, row) => s + ((row as number[])[c] as number), 0);
    perClass[LABELS[c] as string] = {
      precision: predictedCount > 0 ? tp / predictedCount : null,
      recall: support > 0 ? tp / support : null,
      support,
      predicted: predictedCount,
    };
  }

  return { accuracy: actual.length > 0 ? correct / actual.length : 0, confusion, perClass };
}

export function majorityClass(labels: number[]): number {
  const counts = new Map<number, number>();
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  let best = 0;
  let bestCount = -1;
  for (const [label, count] of counts) {
    if (count > bestCount) {
      best = label;
      bestCount = count;
    }
  }
  return best;
}

const pct = (v: number | null) => (v === null ? '   n/a' : `${(v * 100).toFixed(1)}%`);

export function formatEvaluation(ev: Evaluation): string {
  const lines: string[] = [];
  lines.push(`Accuracy: ${pct(ev.accuracy)}`);
  lines.push('');
  lines.push('Confusion matrix (rows = actual, cols = predicted):');
  const header = '            ' + LABELS.map((l) => l.padStart(7)).join('');
  lines.push(header);
  ev.confusion.forEach((row, i) => {
    lines.push(
      `  ${(LABELS[i] as string).padEnd(10)}` + row.map((v) => String(v).padStart(7)).join(''),
    );
  });
  lines.push('');
  for (const label of ['up', 'down'] as const) {
    const s = ev.perClass[label] as ClassStats;
    lines.push(
      `  ${label.padEnd(5)} precision: ${pct(s.precision)}  recall: ${pct(s.recall)}  ` +
        `(predicted ${s.predicted}x, actual ${s.support}x)`,
    );
  }
  return lines.join('\n');
}
