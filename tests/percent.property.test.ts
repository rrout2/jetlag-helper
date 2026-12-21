import assert from "node:assert/strict";
import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/node";
import { formatPercent } from "../src/utils/percent.ts";

const RECOGNIZED_SHAPE = /^(100%|>99%|\d+(\.\d)?%|<0\.1%)$/;

// Mix the full [0, 1] range with narrow bands around every wording threshold so
// rare boundary collisions happen often enough to surface.
const fractionGen = gen.oneOf(
  gen.float64({ min: 0, max: 1 }),
  gen.float64({ min: 0, max: 0.002 }),
  gen.float64({ min: 0.097, max: 0.103 }),
  gen.float64({ min: 0.994, max: 0.9995 }),
  gen.float64({ min: 0.9995, max: 1 }),
);

// Pair a lower and higher fraction that straddle the 99.5%-99.95% rounding
// boundary, where a rounded whole percent can overshoot the wording bucket.
const straddlingPairGen = gen.tuple(
  gen.float64({ min: 0.994, max: 0.9995 }),
  gen.float64({ min: 0.9995, max: 1 }),
);
const pairGen = gen.oneOf(gen.tuple(fractionGen, fractionGen), straddlingPairGen);

function reportedPercentage(text: string): number {
  if (text === "100%") return 100;
  if (text === ">99%") return 99.975;
  if (text === "<0.1%") return 0.05;
  return Number.parseFloat(text);
}

propTest(
  "formatPercent emits a recognized wording shape",
  property(fractionGen, (fraction) => {
    const text = formatPercent(fraction);
    assert.match(text, RECOGNIZED_SHAPE, `formatPercent(${fraction}) -> ${text}`);
  }),
);

propTest(
  "formatPercent reserves 100% for exactly full elimination",
  property(fractionGen, (fraction) => {
    const text = formatPercent(fraction);
    if (text === "100%") {
      assert.equal(
        fraction * 100,
        100,
        `formatPercent(${fraction}) -> "100%" but true percent is ${fraction * 100}`,
      );
    }
  }),
);

propTest(
  "formatPercent reported percentage never decreases as fraction grows",
  property(pairGen, ([a, b]) => {
    const high = Math.max(a, b);
    const low = Math.min(a, b);
    const highText = formatPercent(high);
    const lowText = formatPercent(low);
    const highValue = reportedPercentage(highText);
    const lowValue = reportedPercentage(lowText);
    assert.ok(
      highValue >= lowValue,
      `monotonicity violated: formatPercent(${low}) -> "${lowText}" (${lowValue}) > formatPercent(${high}) -> "${highText}" (${highValue})`,
    );
  }),
);
