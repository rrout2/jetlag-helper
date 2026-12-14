import assert from "node:assert/strict";
import test from "node:test";
import { inverseMercatorY, mercatorY } from "../src/utils/mercator.ts";

test("mercator projection round-trips the map latitudes", () => {
    for (const latitude of [-89, -45, 0, 37.7749, 60, 89]) {
        assert.ok(Math.abs(inverseMercatorY(mercatorY(latitude)) - latitude) < 1e-9);
    }
});

test("the equator projects to zero and north projects negative", () => {
    assert.ok(Math.abs(mercatorY(0)) < 1e-12);
    assert.ok(mercatorY(45) < 0);
    assert.ok(mercatorY(-45) > 0);
});
