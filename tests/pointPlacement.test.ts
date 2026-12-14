import assert from "node:assert/strict";
import test from "node:test";
import {
    LOCATION_TIMEOUT_MS,
    pointFromPosition,
    readMapCenter,
    readMapPoint,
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

test("the map point under the reticle accounts for the map container offset", () => {
    const calls: [number, number][] = [];
    const map = {
        getContainer: () => ({
            getBoundingClientRect: () => ({ left: 4, top: 10 }),
        }),
        unproject: ([x, y]: [number, number]) => {
            calls.push([x, y]);
            return { lng: -122.42, lat: 37.77 };
        },
    };
    assert.deepEqual(
        readMapPoint(map, { x: 164, y: 210 }),
        { longitude: -122.42, latitude: 37.77 }
    );
    assert.deepEqual(calls, [[160, 200]]);
    assert.equal(readMapPoint(null, { x: 10, y: 10 }), null);
    assert.equal(
        readMapPoint({
            ...map,
            unproject: () => ({ lng: NaN, lat: 37.7 }),
        }, { x: 10, y: 10 }),
        null
    );
});
