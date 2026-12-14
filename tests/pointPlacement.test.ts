import assert from "node:assert/strict";
import test from "node:test";
import {
    LOCATION_TIMEOUT_MS,
    pointFromPosition,
    readMapCenter,
} from "../src/utils/pointPlacement.ts";

test("a captured GPS fix becomes a plain clue point", () => {
    assert.deepEqual(
        pointFromPosition({ longitude: -122.4194, latitude: 37.7749 }),
        { longitude: -122.4194, latitude: 37.7749 }
    );
    assert.equal(LOCATION_TIMEOUT_MS > 0, true);
});

test("the map center becomes the manual crosshair point", () => {
    const map = {
        getCenter: () => ({ lng: -122.43, lat: 37.76 }),
    };
    assert.deepEqual(readMapCenter(map), { longitude: -122.43, latitude: 37.76 });
    assert.equal(readMapCenter(null), null);
    assert.equal(readMapCenter({ getCenter: () => ({ lng: NaN, lat: 37.7 }) }), null);
});
