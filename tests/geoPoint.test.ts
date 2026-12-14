import assert from "node:assert/strict";
import test from "node:test";
import {
    MAX_LATITUDE,
    MAX_LONGITUDE,
    isGeoPoint,
    isValidLatitude,
    isValidLongitude,
} from "../src/utils/geoPoint.ts";

test("longitude is limited to the full globe", () => {
    assert.equal(isValidLongitude(0), true);
    assert.equal(isValidLongitude(-180), true);
    assert.equal(isValidLongitude(MAX_LONGITUDE), true);
    assert.equal(isValidLongitude(-180.000001), false);
    assert.equal(isValidLongitude(180.000001), false);
    assert.equal(isValidLongitude(Number.NaN), false);
    assert.equal(isValidLongitude(Number.POSITIVE_INFINITY), false);
    assert.equal(isValidLongitude("west"), false);
    assert.equal(isValidLongitude(null), false);
});

test("latitude is limited to the poles", () => {
    assert.equal(isValidLatitude(37.7749), true);
    assert.equal(isValidLatitude(-MAX_LATITUDE), true);
    assert.equal(isValidLatitude(MAX_LATITUDE), true);
    assert.equal(isValidLatitude(-90.000001), false);
    assert.equal(isValidLatitude(90.000001), false);
    assert.equal(isValidLatitude(Number.NaN), false);
    assert.equal(isValidLatitude(undefined), false);
});

test("a saved point must carry an in-range longitude and latitude", () => {
    assert.equal(isGeoPoint({ longitude: -122.4194, latitude: 37.7749 }), true);
    // Out-of-range values are the failure mode a hand-edited save can produce.
    assert.equal(isGeoPoint({ longitude: 200, latitude: 37.7749 }), false);
    assert.equal(isGeoPoint({ longitude: -122.4194, latitude: 91 }), false);
    assert.equal(isGeoPoint({ longitude: -122.4194 }), false);
    assert.equal(isGeoPoint({ latitude: 37.7749 }), false);
    assert.equal(isGeoPoint(null), false);
    assert.equal(isGeoPoint(undefined), false);
    assert.equal(isGeoPoint([-122.4194, 37.7749]), false);
    assert.equal(isGeoPoint("point"), false);
});
