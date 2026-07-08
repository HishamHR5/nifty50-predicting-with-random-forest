declare module 'ml-random-forest' {
  export interface RandomForestOptions {
    nEstimators?: number;
    seed?: number;
    maxFeatures?: number;
    replacement?: boolean;
    treeOptions?: Record<string, unknown>;
    useSampleBagging?: boolean;
  }

  export class RandomForestClassifier {
    constructor(options?: RandomForestOptions);
    train(trainingSet: number[][], trainingValues: number[]): void;
    predict(toPredict: number[][]): number[];
    /** Fraction of trees voting `label`, per row. Available in ml-random-forest >= 2. */
    predictProbability(toPredict: number[][], label: number): number[];
    toJSON(): unknown;
    static load(model: unknown): RandomForestClassifier;
  }
}
