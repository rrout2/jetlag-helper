import assert from "node:assert/strict";
import test from "node:test";

import { MapStatus } from "../src/consts/mapLayers.ts";
import {
    candidateForSelection,
    landmarkSourceKey,
    nearestCandidate,
    nearestLandmarkIndex,
    pointDistanceMiles,
} from "../src/utils/landmarkMatching.ts";

const HOSPITALS = [
    { longitude: -122.4091568, latitude: 37.79543194, name: "Chinese Hospital" },
    { longitude: -122.4562381, latitude: 37.78644473, name: "CPMC California Campus" },
    { longitude: -122.4344964, latitude: 37.76829443, name: "CPMC Davies Campus" },
];

// One triangular cell per landmark keeps the arithmetic independent of the
// map's real Voronoi projection.
const CELLS = HOSPITALS.map((_, index) => [
    { longitude: index, latitude: 0 },
    { longitude: index + 1, latitude: 0 },
    { longitude: index, latitude: 1 },
    { longitude: index, latitude: 0 },
]);

function closeTo(actual: number | null, expected: number, tolerance = 0.05) {
    assert.notEqual(actual, null);
    assert.ok(
        Math.abs((actual as number) - expected) <= tolerance,
        `expected ${actual} to be within ${tolerance} of ${expected}`
    );
}

test("the nearest landmark is the one with the shortest great-circle distance", () => {
    const anchor = { longitude: -122.4562, latitude: 37.7864 };
    const index = nearestLandmarkIndex(HOSPITALS, anchor);

    assert.equal(index, 1);
    closeTo(pointDistanceMiles(anchor, HOSPITALS[1]), 0);
});

test("distance is reported in miles, not degrees", () => {
    // One degree of latitude is about 69 miles anywhere on the globe.
    closeTo(
        pointDistanceMiles(
            { longitude: -122.4, latitude: 37.7 },
            { longitude: -122.4, latitude: 38.7 }
        ),
        69.1,
        0.2
    );
});

test("a nearest candidate keeps the landmark name, key and its own region", () => {
    const anchor = { longitude: -122.4345, latitude: 37.7683 };
    const candidate = nearestCandidate(
        MapStatus.HOSPITALS,
        HOSPITALS,
        CELLS,
        anchor
    );

    assert.ok(candidate);
    assert.equal(candidate.label, "CPMC Davies Campus");
    assert.equal(
        candidate.sourceKey,
        landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[2])
    );
    assert.equal(candidate.area.type, "Polygon");
    assert.deepEqual(candidate.area.coordinates[0][0], [2, 0]);
    assert.deepEqual(
        candidate.area.coordinates[0][candidate.area.coordinates[0].length - 1],
        [2, 0]
    );
    closeTo(candidate.distanceMiles, 0);
});

test("a marker override selects a landmark that is not the nearest one", () => {
    const anchor = { longitude: -122.4562, latitude: 37.7864 };
    const sourceKey = landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[2]);
    const candidate = candidateForSelection(
        MapStatus.HOSPITALS,
        HOSPITALS,
        CELLS,
        anchor,
        sourceKey
    );

    assert.ok(candidate);
    assert.equal(candidate.label, "CPMC Davies Campus");
    assert.ok((candidate.distanceMiles ?? 0) > 0.5);
});

test("missing cells, empty categories and unknown selections yield no candidate", () => {
    const anchor = { longitude: -122.43, latitude: 37.76 };
    assert.equal(nearestCandidate(MapStatus.HOSPITALS, [], [], anchor), null);
    assert.equal(nearestLandmarkIndex([], anchor), null);
    assert.equal(
        nearestCandidate(MapStatus.HOSPITALS, HOSPITALS, [CELLS[0], null, null], anchor),
        null
    );
    assert.equal(
        candidateForSelection(
            MapStatus.HOSPITALS,
            HOSPITALS,
            CELLS,
            anchor,
            "landmark:not-a-landmark"
        ),
        null
    );
});

test("no search point proposes no landmark", () => {
    assert.equal(
        nearestCandidate(MapStatus.HOSPITALS, HOSPITALS, CELLS, null),
        null
    );
});
