import assert from "node:assert/strict";
import test from "node:test";

import {
    bboxPolygon,
    destination,
} from "@turf/turf";
import type { Polygon } from "geojson";

import {
    TOP_LEFT,
    BOTTOM_RIGHT,
} from "../src/consts/coordinates.ts";
import {
    areaBounds,
    areaContains,
    clueArea,
    polygonArea,
    questionArea,
    radarArea,
    remainingFraction,
    searchAreaForClues,
    type Area,
    type Clue,
    type CluePoint,
} from "../src/utils/clues.ts";
import { TEST_PLAYABLE_AREA, squareMiles } from "./playableFixture.ts";

const SF_CENTER: CluePoint = { longitude: -122.43, latitude: 37.76 };
const PLAYABLE = TEST_PLAYABLE_AREA;

const remainingArea = (clues: readonly Clue[]) =>
    searchAreaForClues(clues, PLAYABLE).area;

function sfBoundsPolygon(): Polygon {
    return bboxPolygon([
        TOP_LEFT.longitude,
        BOTTOM_RIGHT.latitude,
        BOTTOM_RIGHT.longitude,
        TOP_LEFT.latitude,
    ]).geometry;
}

function rect(
    west: number,
    south: number,
    east: number,
    north: number
): Polygon {
    return {
        type: "Polygon",
        coordinates: [
            [
                [west, south],
                [east, south],
                [east, north],
                [west, north],
                [west, south],
            ],
        ],
    };
}

function radarClue(
    id: string,
    answer: "keep" | "exclude",
    radiusMiles: number,
    center: CluePoint = SF_CENTER
): Clue {
    return {
        id,
        label: id,
        answer,
        enabled: true,
        kind: "radar",
        center,
        radiusMiles,
    };
}

test("a custom radar radius larger than the Earth covers the whole play area", () => {
    const largerThanEarth = 1e300;
    const kept = remainingArea([radarClue("inside", "keep", largerThanEarth)]);
    assert.ok(kept);
    assert.equal(squareMiles(kept), squareMiles(sfBoundsPolygon()));
    assert.equal(remainingArea([radarClue("outside", "exclude", largerThanEarth)]), null);
});

function areaClue(
    id: string,
    answer: "keep" | "exclude",
    polygon: Area,
    kind: "matching" | "thermometer" = "matching"
): Clue {
    return {
        id,
        label: id,
        answer,
        enabled: true,
        kind,
        area: polygon,
    };
}

function offset(point: CluePoint, miles: number, bearing: number): CluePoint {
    const [longitude, latitude] = destination(
        [point.longitude, point.latitude],
        miles,
        bearing,
        { units: "miles" }
    ).geometry.coordinates;
    return { longitude, latitude };
}

function assertClose(
    actual: number,
    expected: number,
    relativeTolerance: number
): void {
    const difference = Math.abs(actual - expected);
    assert.ok(
        difference <= Math.abs(expected) * relativeTolerance,
        `expected ${actual} to be within ${relativeTolerance} of ${expected} (diff ${difference})`
    );
}

test("radarArea returns a closed polygon around the center", () => {
    const radar = radarArea(SF_CENTER, 1, PLAYABLE);
    const ring = radar.coordinates[0];

    assert.equal(radar.type, "Polygon");
    assert.ok(ring.length >= 4);
    assert.deepEqual(ring[0], ring[ring.length - 1]);
    assert.equal(areaContains(radar, SF_CENTER), true);
    assert.equal(
        areaContains(radar, offset(SF_CENTER, 5, 90)),
        false
    );
    // The polygon approximates a circle, so allow a small deficit.
    assertClose(squareMiles(radar), Math.PI, 0.01);
});

test("radarArea is deterministic and does not share output state", () => {
    const first = radarArea(SF_CENTER, 0.5, PLAYABLE);
    const second = radarArea(SF_CENTER, 0.5, PLAYABLE);

    assert.deepEqual(first, second);
    assert.notEqual(first, second);
    assert.notEqual(first.coordinates, second.coordinates);
});

test("clueArea dispatches radar clues and passes area clues through", () => {
    const center = { longitude: -122.44, latitude: 37.77 };
    const radar = radarClue("radar", "keep", 0.75, center);
    assert.deepEqual(clueArea(radar, PLAYABLE), radarArea(center, 0.75, PLAYABLE));

    const polygon = rect(-122.48, 37.74, -122.4, 37.8);
    for (const kind of ["matching", "thermometer"] as const) {
        const clue = areaClue("area", "keep", polygon, kind);
        assert.equal(clueArea(clue, PLAYABLE), polygon);
    }
});

test("polygonArea closes rings, drops duplicates, and rejects degenerates", () => {
    assert.deepEqual(polygonArea([]), null);
    assert.deepEqual(
        polygonArea([
            { longitude: 0, latitude: 0 },
            { longitude: 1, latitude: 0 },
        ]),
        null
    );

    // Consecutive duplicate vertices collapse to a line.
    assert.deepEqual(
        polygonArea([
            { longitude: 0, latitude: 0 },
            { longitude: 0, latitude: 0 },
            { longitude: 1, latitude: 1 },
            { longitude: 2, latitude: 2 },
        ]),
        null
    );

    // Collinear points have zero area.
    assert.deepEqual(
        polygonArea([
            { longitude: 0, latitude: 0 },
            { longitude: 1, latitude: 1 },
            { longitude: 2, latitude: 2 },
        ]),
        null
    );

    assert.deepEqual(polygonArea([
        { longitude: 0, latitude: 0 },
        { longitude: 1, latitude: 0 },
        { longitude: Number.NaN, latitude: 1 },
    ]), null);

    assert.deepEqual(
        polygonArea([
            { longitude: 0, latitude: 0 },
            { longitude: 1, latitude: 0 },
            { longitude: 1, latitude: 1 },
        ]),
        {
            type: "Polygon",
            coordinates: [
                [
                    [0, 0],
                    [1, 0],
                    [1, 1],
                    [0, 0],
                ],
            ],
        }
    );

    // An explicitly closed ring is not closed twice.
    assert.deepEqual(
        polygonArea([
            { longitude: 0, latitude: 0 },
            { longitude: 1, latitude: 0 },
            { longitude: 1, latitude: 1 },
            { longitude: 0, latitude: 0 },
        ]),
        {
            type: "Polygon",
            coordinates: [
                [
                    [0, 0],
                    [1, 0],
                    [1, 1],
                    [0, 0],
                ],
            ],
        }
    );
});

test("areaContains handles polygons, multipolygons, and holes", () => {
    const polygon = rect(-122.5, 37.72, -122.4, 37.8);
    assert.equal(
        areaContains(polygon, { longitude: -122.45, latitude: 37.76 }),
        true
    );
    assert.equal(
        areaContains(polygon, { longitude: -122.39, latitude: 37.76 }),
        false
    );
    // Boundary counts as contained by default.
    assert.equal(
        areaContains(polygon, { longitude: -122.5, latitude: 37.76 }),
        true
    );

    const multiPolygon: Area = {
        type: "MultiPolygon",
        coordinates: [
            rect(-122.5, 37.72, -122.46, 37.76).coordinates,
            rect(-122.44, 37.72, -122.4, 37.76).coordinates,
        ],
    };
    assert.equal(
        areaContains(multiPolygon, { longitude: -122.48, latitude: 37.74 }),
        true
    );
    assert.equal(
        areaContains(multiPolygon, { longitude: -122.42, latitude: 37.74 }),
        true
    );
    assert.equal(
        areaContains(multiPolygon, { longitude: -122.45, latitude: 37.74 }),
        false
    );

    const holed: Area = {
        type: "Polygon",
        coordinates: [
            rect(-122.5, 37.72, -122.4, 37.8).coordinates[0],
            rect(-122.47, 37.74, -122.43, 37.78).coordinates[0],
        ],
    };
    assert.equal(
        areaContains(holed, { longitude: -122.45, latitude: 37.76 }),
        false
    );
    assert.equal(
        areaContains(holed, { longitude: -122.49, latitude: 37.76 }),
        true
    );
});

test("remainingArea starts from the SF bounds when nothing is enabled", () => {
    const bounds = sfBoundsPolygon();
    const result = remainingArea([]);

    assert.ok(result);
    assertClose(squareMiles(result), squareMiles(bounds), 1e-9);
    assert.equal(
        areaContains(result, { longitude: TOP_LEFT.longitude, latitude: TOP_LEFT.latitude }),
        true
    );
    assert.equal(
        areaContains(result, { longitude: BOTTOM_RIGHT.longitude, latitude: BOTTOM_RIGHT.latitude }),
        true
    );

    const disabled = remainingArea([
        { ...radarClue("radar", "exclude", 2), enabled: false },
        { ...areaClue("area", "keep", rect(-122.5, 37.72, -122.4, 37.8)), enabled: false },
    ]);
    assert.ok(disabled);
    assertClose(squareMiles(disabled), squareMiles(bounds), 1e-9);
});

test("remainingArea keeps and excludes radar circles", () => {
    const bounds = sfBoundsPolygon();

    const kept = remainingArea([radarClue("keep", "keep", 1)]);
    assert.ok(kept);
    assert.equal(areaContains(kept, SF_CENTER), true);
    assert.equal(areaContains(kept, offset(SF_CENTER, 5, 90)), false);
    assertClose(squareMiles(kept), Math.PI, 0.01);

    const excluded = remainingArea([radarClue("exclude", "exclude", 1)]);
    assert.ok(excluded);
    assert.equal(areaContains(excluded, SF_CENTER), false);
    assert.equal(areaContains(excluded, offset(SF_CENTER, 3, 90)), true);
    assertClose(
        squareMiles(excluded),
        squareMiles(bounds) - Math.PI,
        0.01
    );
});

test("remainingArea intersects and subtracts multiple clues in order", () => {
    const west = offset(SF_CENTER, 0.4, 270);
    const east = offset(SF_CENTER, 0.4, 90);
    const outsideMatch = offset(SF_CENTER, 1.5, 90);

    const result = remainingArea([
        areaClue("match", "keep", rect(-122.45, 37.74, -122.41, 37.78), "matching"),
        radarClue("west", "exclude", 0.3, west),
        radarClue("east", "exclude", 0.3, east),
    ]);
    assert.ok(result);
    assert.equal(areaContains(result, west), false);
    assert.equal(areaContains(result, east), false);
    assert.equal(areaContains(result, outsideMatch), false);
    assert.equal(areaContains(result, SF_CENTER), true);
});

test("remainingArea returns null for conflicting clues and exact cancellation", () => {
    const square = rect(-122.5, 37.72, -122.4, 37.8);
    assert.equal(
        remainingArea([
            areaClue("keep", "keep", square),
            areaClue("exclude", "exclude", square),
        ]),
        null
    );
    assert.equal(searchAreaForClues([
        areaClue("keep", "keep", square),
        areaClue("exclude", "exclude", square),
    ], PLAYABLE).conflictClueId, "exclude");

    const bounds = sfBoundsPolygon();
    assert.equal(
        remainingArea([areaClue("bounds", "exclude", bounds)]),
        null
    );
});

test("remainingArea tolerates projected-corner drift on the SF bounds", () => {
    const drift = 1e-12;
    const west = TOP_LEFT.longitude + drift;
    const east = BOTTOM_RIGHT.longitude - drift;
    const north = TOP_LEFT.latitude - drift;
    const south = BOTTOM_RIGHT.latitude + drift;
    const projectedBounds: Polygon = {
        type: "Polygon",
        coordinates: [
            [
                [west, south],
                [east, south],
                [east, north],
                [west, north],
                [west, south],
            ],
        ],
    };

    // Differencing an almost-identical bounds polygon must not leave a sliver.
    assert.equal(
        remainingArea([areaClue("noisy", "exclude", projectedBounds)]),
        null
    );

    const kept = remainingArea([areaClue("noisy", "keep", projectedBounds)]);
    assert.ok(kept);
    assertClose(
        squareMiles(kept),
        squareMiles(sfBoundsPolygon()),
        1e-6
    );
});

test("remainingArea ignores disjoint adjacent keeps but keeps adjacent halves apart", () => {
    const middleLongitude =
        (TOP_LEFT.longitude + BOTTOM_RIGHT.longitude) / 2;
    const left = rect(
        TOP_LEFT.longitude,
        BOTTOM_RIGHT.latitude,
        middleLongitude,
        TOP_LEFT.latitude
    );
    const right = rect(
        middleLongitude,
        BOTTOM_RIGHT.latitude,
        BOTTOM_RIGHT.longitude,
        TOP_LEFT.latitude
    );

    // Two disjoint halves cannot both contain the target.
    assert.equal(
        remainingArea([
            areaClue("left", "keep", left),
            areaClue("right", "keep", right),
        ]),
        null
    );

    const result = remainingArea([
        areaClue("left", "exclude", left),
    ]);
    assert.ok(result);
    assertClose(
        squareMiles(result),
        squareMiles(sfBoundsPolygon()) / 2,
        1e-6
    );
    assert.equal(
        areaContains(result, {
            longitude: middleLongitude + 1e-6,
            latitude: 37.76,
        }),
        true
    );
    assert.equal(
        areaContains(result, {
            longitude: middleLongitude - 1e-6,
            latitude: 37.76,
        }),
        false
    );
});

test("remainingArea supports MultiPolygon clue areas", () => {
    const left = rect(-122.5, 37.72, -122.46, 37.76);
    const right = rect(-122.44, 37.72, -122.4, 37.76);
    const multiPolygon: Area = {
        type: "MultiPolygon",
        coordinates: [left.coordinates, right.coordinates],
    };

    const kept = remainingArea([
        areaClue("multi-keep", "keep", multiPolygon, "matching"),
    ]);
    assert.ok(kept);
    assert.equal(
        areaContains(kept, { longitude: -122.48, latitude: 37.74 }),
        true
    );
    assert.equal(
        areaContains(kept, { longitude: -122.42, latitude: 37.74 }),
        true
    );
    assert.equal(
        areaContains(kept, { longitude: -122.45, latitude: 37.74 }),
        false
    );

    const excluded = remainingArea([
        areaClue("multi-exclude", "exclude", multiPolygon),
    ]);
    assert.ok(excluded);
    assert.equal(
        areaContains(excluded, { longitude: -122.48, latitude: 37.74 }),
        false
    );
    assert.equal(
        areaContains(excluded, { longitude: -122.42, latitude: 37.74 }),
        false
    );
    assert.equal(
        areaContains(excluded, { longitude: -122.45, latitude: 37.74 }),
        true
    );
});

test("remainingArea preserves holes from clue areas", () => {
    const outer = rect(-122.5, 37.72, -122.4, 37.8);
    const hole = rect(-122.47, 37.74, -122.43, 37.78);
    const holed: Area = {
        type: "Polygon",
        coordinates: [outer.coordinates[0], hole.coordinates[0]],
    };

    const result = remainingArea([
        areaClue("holed", "keep", holed, "thermometer"),
    ]);
    assert.ok(result);
    assert.equal(
        areaContains(result, { longitude: -122.45, latitude: 37.76 }),
        false
    );
    assert.equal(
        areaContains(result, { longitude: -122.49, latitude: 37.76 }),
        true
    );
    assert.equal(
        areaContains(result, { longitude: -122.39, latitude: 37.76 }),
        false
    );
});

test("remainingArea reflects disabling and re-enabling a clue", () => {
    const clue = radarClue("toggle", "exclude", 0.5);
    const boundsArea = squareMiles(sfBoundsPolygon());

    const enabledArea = remainingArea([clue]);
    assert.ok(enabledArea);
    const disabledArea = remainingArea([{ ...clue, enabled: false }]);
    assert.ok(disabledArea);
    const undoArea = remainingArea([{ ...clue, enabled: true }]);
    assert.ok(undoArea);

    assert.ok(squareMiles(enabledArea) < boundsArea);
    assertClose(squareMiles(disabledArea), boundsArea, 1e-9);
    assert.deepEqual(undoArea, enabledArea);
});

test("remainingArea does not mutate clue geometry", () => {
    const clue = areaClue(
        "immutable",
        "exclude",
        rect(-122.5, 37.72, -122.4, 37.8)
    );
    const before = JSON.stringify(clue);

    remainingArea([clue]);
    assert.equal(JSON.stringify(clue), before);
});

test("remainingArea clips every result to the playable polygon", () => {
    // A keep area that reaches past the west edge of the playable rectangle.
    const beyond = rect(-122.60, 37.72, -122.45, 37.80);
    const result = remainingArea([areaClue("west", "keep", beyond)]);
    assert.ok(result);
    assertClose(
        squareMiles(result),
        squareMiles(rect(TOP_LEFT.longitude, 37.72, -122.45, 37.8)),
        1e-6
    );
    assert.equal(
        areaContains(result, { longitude: -122.51, latitude: 37.76 }),
        true
    );
    assert.equal(
        areaContains(result, { longitude: -122.59, latitude: 37.76 }),
        false
    );
    assert.equal(
        areaContains(result, { longitude: -122.44, latitude: 37.76 }),
        false
    );
});

test("remainingArea can leave disconnected regions with a combined fit", () => {
    // A cut that spans the full playable height separates west from east.
    const cut = rect(-122.46, BOTTOM_RIGHT.latitude, -122.44, TOP_LEFT.latitude);
    const result = remainingArea([areaClue("cut-out", "exclude", cut)]);
    assert.ok(result);
    assert.equal(result.type, "MultiPolygon");
    assertClose(
        squareMiles(result),
        squareMiles(PLAYABLE) - squareMiles(cut),
        1e-6
    );
    assert.equal(
        areaContains(result, { longitude: -122.45, latitude: 37.76 }),
        false
    );
    assert.equal(
        areaContains(result, { longitude: -122.48, latitude: 37.76 }),
        true
    );
    assert.equal(
        areaContains(result, { longitude: -122.40, latitude: 37.76 }),
        true
    );
    assert.deepEqual(areaBounds(result), [
        [TOP_LEFT.longitude, BOTTOM_RIGHT.latitude],
        [BOTTOM_RIGHT.longitude, TOP_LEFT.latitude],
    ]);
});

test("remainingFraction measures against the original playable area", () => {
    const half = rect(
        TOP_LEFT.longitude,
        BOTTOM_RIGHT.latitude,
        (TOP_LEFT.longitude + BOTTOM_RIGHT.longitude) / 2,
        TOP_LEFT.latitude
    );

    const untouched = searchAreaForClues([], PLAYABLE);
    assert.equal(remainingFraction(PLAYABLE, untouched.area), 1);

    const halved = searchAreaForClues([areaClue("half", "exclude", half)], PLAYABLE);
    assertClose(remainingFraction(PLAYABLE, halved.area)!, 0.5, 1e-9);

    const empty = searchAreaForClues(
        [areaClue("all", "exclude", PLAYABLE)],
        PLAYABLE
    );
    assert.equal(empty.area, null);
    assert.equal(remainingFraction(PLAYABLE, empty.area), null);
});

test("remainingFraction never divides by zero", () => {
    assert.equal(remainingFraction(PLAYABLE, null), null);
    const zeroArea: Area = {
        type: "Polygon",
        coordinates: [[[0, 0], [0, 0], [0, 0], [0, 0]]],
    };
    assert.equal(remainingFraction(zeroArea, PLAYABLE), null);
});

test("questionArea gives a configured question the same region it would record", () => {
    const center = { longitude: -122.44, latitude: 37.77 };
    assert.deepEqual(
        questionArea({ kind: "radar", center, radiusMiles: 0.75 }, PLAYABLE),
        radarArea(center, 0.75, PLAYABLE)
    );

    const polygon = rect(-122.48, 37.74, -122.4, 37.8);
    for (const kind of ["matching", "thermometer"] as const) {
        assert.equal(questionArea({ kind, area: polygon }, PLAYABLE), polygon);
    }
});
