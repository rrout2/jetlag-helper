import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_MAP_STYLE,
    MAP_STYLE_OPTIONS,
    isMapStyleId,
    mapStyleLabel,
    mapStyleUrl,
} from "../src/utils/mapStyles.ts";

test("the style catalog offers one distinct map per id", () => {
    const ids = MAP_STYLE_OPTIONS.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.length >= 2);
    assert.ok(ids.includes(DEFAULT_MAP_STYLE));
});

test("a style id resolves to its mapbox url and label", () => {
    assert.equal(mapStyleUrl("streets"), "mapbox://styles/mapbox/streets-v12");
    assert.equal(mapStyleUrl("dark"), "mapbox://styles/mapbox/dark-v10");
    assert.equal(mapStyleLabel("satellite"), "Satellite");
});

test("saved styles are validated instead of trusted", () => {
    assert.equal(isMapStyleId("dark"), true);
    assert.equal(isMapStyleId("volcano"), false);
    assert.equal(isMapStyleId(3), false);
    assert.equal(isMapStyleId(null), false);
});
