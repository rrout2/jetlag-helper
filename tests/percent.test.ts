import assert from "node:assert/strict";
import test from "node:test";
import { formatPercent } from "../src/utils/percent.ts";

test("percentage wording keeps its established thresholds", () => {
    assert.equal(formatPercent(1), "100%");
    assert.equal(formatPercent(0.9996), ">99%");
    assert.equal(formatPercent(0.5), "50%");
    assert.equal(formatPercent(0.095), "9.5%");
    assert.equal(formatPercent(0.0005), "<0.1%");
    // Zero is a real value for an answer that removes nothing.
    assert.equal(formatPercent(0), "0.0%");
});

test("rounding near full never borrows 100% or drops below >99%", () => {
    assert.equal(formatPercent(0.994), "99%");
    assert.equal(formatPercent(0.995), "99%");
    assert.equal(formatPercent(0.9994), "99%");
    assert.equal(formatPercent(0.9995), "99%");
    assert.equal(formatPercent(0.9996), ">99%");
    assert.equal(formatPercent(1), "100%");
});
