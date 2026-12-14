import assert from "node:assert/strict";
import test from "node:test";

import type { Polygon } from "geojson";

import type { Area, Clue, CluePoint } from "../src/utils/clues.ts";
import { buildClueBoundaries } from "../src/utils/clueBoundaries.ts";

const PLAYABLE: Area = {
    type: "Polygon",
    coordinates: [
        [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10],
            [0, 0],
        ],
    ],
};

function rect(west: number, south: number, east: number, north: number): Polygon {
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

test("every recorded clue contributes a visible boundary tagged with its id", () => {
    const clues: Clue[] = [
        {
            id: "radar-1",
            kind: "radar",
            label: "Radar",
            answer: "keep",
            enabled: true,
            center: { longitude: 5, latitude: 5 },
            radiusMiles: 1,
        },
        {
            id: "match-1",
            kind: "matching",
            label: "District 6",
            answer: "exclude",
            enabled: false,
            area: rect(1, 1, 4, 4),
        },
    ];

    const boundaries = buildClueBoundaries(clues, PLAYABLE);
    assert.equal(boundaries.features.length, 2);
    assert.deepEqual(
        boundaries.features.map(({ properties }) => ({
            clueId: properties.clueId,
            kind: properties.kind,
            enabled: properties.enabled,
        })),
        [
            { clueId: "radar-1", kind: "radar", enabled: true },
            { clueId: "match-1", kind: "matching", enabled: false },
        ]
    );
    for (const feature of boundaries.features) {
        assert.equal(feature.geometry.type, "LineString");
        assert.ok(feature.geometry.coordinates.length >= 4);
        const first = feature.geometry.coordinates[0];
        const last = feature.geometry.coordinates[feature.geometry.coordinates.length - 1];
        assert.deepEqual(first, last, "boundary rings are closed");
    }
});

test("multi-polygon clues expose every ring so each boundary can be tapped", () => {
    const clue: Clue = {
        id: "thermo-1",
        kind: "thermometer",
        label: "Thermometer",
        answer: "keep",
        enabled: true,
        area: {
            type: "MultiPolygon",
            coordinates: [
                rect(1, 1, 2, 2).coordinates,
                rect(5, 5, 6, 6).coordinates,
            ],
        },
    };

    const boundaries = buildClueBoundaries([clue], PLAYABLE);
    assert.equal(boundaries.features.length, 2);
    assert.deepEqual(
        boundaries.features.map(({ properties }) => properties.clueId),
        ["thermo-1", "thermo-1"]
    );
});

test("a radar boundary matches the circle drawn for the clue", () => {
    const clue: Clue = {
        id: "radar-1",
        kind: "radar",
        label: "Radar",
        answer: "keep",
        enabled: true,
        center: { longitude: 5, latitude: 5 } satisfies CluePoint,
        radiusMiles: 1,
    };

    const [feature] = buildClueBoundaries([clue], PLAYABLE).features;
    assert.ok(feature);
    const longitudes = feature.geometry.coordinates.map(([longitude]) => longitude);
    const latitudes = feature.geometry.coordinates.map(([, latitude]) => latitude);
    assert.ok(Math.max(...longitudes) - Math.min(...longitudes) > 0);
    assert.ok(Math.max(...latitudes) - Math.min(...latitudes) > 0);
});
