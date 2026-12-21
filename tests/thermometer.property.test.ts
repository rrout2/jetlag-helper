import assert from "node:assert/strict";

import { area as turfArea } from "@turf/turf";
import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/node";

import { BOTTOM_RIGHT, TOP_LEFT } from "../src/consts/coordinates.ts";
import {
    areaContains,
    polygonArea,
    type CluePoint,
} from "../src/utils/clues.ts";
import {
    thermometerAnswerForPoint,
    thermometerDistancesMiles,
    thermometerDistanceMiles,
    thermometerPointSide,
    thermometerSides,
    thermometerSuggestion,
} from "../src/utils/thermometerQuestion.ts";
import {
    CURRENT_THERMOMETER_GEOMETRY_VERSION,
    LEGACY_THERMOMETER_GEOMETRY_VERSION,
    type ThermometerGeometryVersion,
} from "../src/utils/thermometerMetadata.ts";

const WEST = TOP_LEFT.longitude;
const EAST = BOTTOM_RIGHT.longitude;
const NORTH = TOP_LEFT.latitude;
const SOUTH = BOTTOM_RIGHT.latitude;

const ENDPOINT_INSET = 1e-4;
const MIN_GENERATED_SEPARATION_MILES = 0.01;
const SIDE_MARGIN_MILES = 1e-6;
const PARTITION_RELATIVE_TOLERANCE = 1e-6;
const GEOMETRY_VERSIONS: readonly ThermometerGeometryVersion[] = [
    CURRENT_THERMOMETER_GEOMETRY_VERSION,
    LEGACY_THERMOMETER_GEOMETRY_VERSION,
];

function clamp(value: number, minimum: number, maximum: number): number {
    return Math.min(maximum, Math.max(minimum, value));
}

function formatPoint(point: CluePoint): string {
    return `(${point.longitude}, ${point.latitude})`;
}

const endpointGen = gen
    .tuple(
        gen.float64({ min: WEST + ENDPOINT_INSET, max: EAST - ENDPOINT_INSET }),
        gen.float64({ min: SOUTH + ENDPOINT_INSET, max: NORTH - ENDPOINT_INSET }),
    )
    .map(([longitude, latitude]) => ({ longitude, latitude }));

const pointGen = gen
    .tuple(
        gen.float64({ min: WEST, max: EAST }),
        gen.float64({ min: SOUTH, max: NORTH }),
    )
    .map(([longitude, latitude]) => ({ longitude, latitude }));

const separatedPairGen = gen
    .tuple(endpointGen, endpointGen)
    .filter(
        ([start, finish]) =>
            thermometerDistanceMiles(start, finish) >=
            MIN_GENERATED_SEPARATION_MILES,
    );

// Mix probes anywhere on the map with probes deliberately near the divider
// (a perturbation of a point blended between the two endpoints).
const scenarioGen = gen
    .tuple(
        endpointGen,
        endpointGen,
        gen.bool(),
        pointGen,
        gen.float64({ min: 0.45, max: 0.55 }),
        gen.float64({ min: -(EAST - WEST) * 0.05, max: (EAST - WEST) * 0.05 }),
        gen.float64({ min: -(NORTH - SOUTH) * 0.05, max: (NORTH - SOUTH) * 0.05 }),
    )
    .filter(
        ([start, finish]) =>
            thermometerDistanceMiles(start, finish) >=
            MIN_GENERATED_SEPARATION_MILES,
    )
    .map(
        ([
            start,
            finish,
            useUniformProbe,
            uniformProbe,
            blend,
            longitudeOffset,
            latitudeOffset,
        ]) => {
            const blendedProbe: CluePoint = {
                longitude: clamp(
                    start.longitude +
                        blend * (finish.longitude - start.longitude) +
                        longitudeOffset,
                    WEST,
                    EAST,
                ),
                latitude: clamp(
                    start.latitude +
                        blend * (finish.latitude - start.latitude) +
                        latitudeOffset,
                    SOUTH,
                    NORTH,
                ),
            };
            return {
                start,
                finish,
                probe: useUniformProbe ? uniformProbe : blendedProbe,
            };
        },
    );

const boundsPolygon = polygonArea([
    { longitude: WEST, latitude: SOUTH },
    { longitude: EAST, latitude: SOUTH },
    { longitude: EAST, latitude: NORTH },
    { longitude: WEST, latitude: NORTH },
]);
if (!boundsPolygon) {
    throw new Error("map bounds did not form a polygon");
}
const MAP_BOUNDS_AREA = turfArea(boundsPolygon);

propTest(
    "thermometerSides constructs both sides for every separated interior pair",
    property(separatedPairGen, ([start, finish]) => {
        for (const version of GEOMETRY_VERSIONS) {
            const sides = thermometerSides(start, finish, version);
            assert.ok(
                sides,
                `thermometerSides returned null for start=${formatPoint(start)} finish=${formatPoint(finish)} version=${version}`,
            );
        }
    }),
);

propTest(
    "thermometerPointSide agrees with the drawn geographic polygons",
    property(scenarioGen, ({ start, finish, probe }) => {
        const sides = thermometerSides(
            start,
            finish,
            CURRENT_THERMOMETER_GEOMETRY_VERSION,
        );
        assert.ok(
            sides,
            `thermometerSides returned null for start=${formatPoint(start)} finish=${formatPoint(finish)}`,
        );

        const distances = thermometerDistancesMiles(start, finish, probe);
        assert.ok(
            distances,
            `thermometerDistancesMiles returned null for probe=${formatPoint(probe)}`,
        );
        if (Math.abs(distances.finish - distances.start) <= SIDE_MARGIN_MILES) {
            return;
        }

        const side = thermometerPointSide(start, finish, probe);
        const inStart = areaContains(sides.start, probe);
        const inFinish = areaContains(sides.finish, probe);
        const context =
            `start=${formatPoint(start)} finish=${formatPoint(finish)} probe=${formatPoint(probe)} ` +
            `side=${side} inStart=${inStart} inFinish=${inFinish} ` +
            `distances.start=${distances.start} distances.finish=${distances.finish}`;

        if (side === "finish") {
            assert.equal(inFinish, true, `finish side missing from finish area: ${context}`);
            assert.equal(inStart, false, `finish side also inside start area: ${context}`);
            assert.equal(thermometerSuggestion(start, finish, probe), "hotter", context);
            assert.equal(thermometerAnswerForPoint(start, finish, probe), "keep", context);
        } else if (side === "start") {
            assert.equal(inStart, true, `start side missing from start area: ${context}`);
            assert.equal(inFinish, false, `start side also inside finish area: ${context}`);
            assert.equal(thermometerSuggestion(start, finish, probe), "colder", context);
            assert.equal(thermometerAnswerForPoint(start, finish, probe), "exclude", context);
        } else {
            assert.fail(`thermometerPointSide returned null away from the divider: ${context}`);
        }
    }),
);

propTest(
    "reversing the thermometer endpoints swaps the sides of every probe",
    property(scenarioGen, ({ start, finish, probe }) => {
        const forwardSide = thermometerPointSide(start, finish, probe);
        const reverseSide = thermometerPointSide(finish, start, probe);
        const expectedReverse =
            forwardSide === null
                ? null
                : forwardSide === "start"
                  ? "finish"
                  : "start";
        assert.equal(
            reverseSide,
            expectedReverse,
            `start=${formatPoint(start)} finish=${formatPoint(finish)} probe=${formatPoint(probe)} forward=${forwardSide} reverse=${reverseSide}`,
        );

        const distances = thermometerDistancesMiles(start, finish, probe);
        assert.ok(
            distances,
            `thermometerDistancesMiles returned null for probe=${formatPoint(probe)}`,
        );
        if (Math.abs(distances.finish - distances.start) <= SIDE_MARGIN_MILES) {
            return;
        }

        for (const version of GEOMETRY_VERSIONS) {
            const sides = thermometerSides(start, finish, version);
            const reversed = thermometerSides(finish, start, version);
            assert.ok(
                sides && reversed,
                `thermometerSides returned null for start=${formatPoint(start)} finish=${formatPoint(finish)} version=${version}`,
            );
            const context =
                `start=${formatPoint(start)} finish=${formatPoint(finish)} probe=${formatPoint(probe)} version=${version}`;
            assert.equal(
                areaContains(sides.finish, probe),
                areaContains(reversed.start, probe),
                `finish area did not match reversed start area: ${context}`,
            );
            assert.equal(
                areaContains(sides.start, probe),
                areaContains(reversed.finish, probe),
                `start area did not match reversed finish area: ${context}`,
            );
        }
    }),
);

propTest(
    "the two thermometer sides partition the map bounds",
    property(separatedPairGen, ([start, finish]) => {
        for (const version of GEOMETRY_VERSIONS) {
            const sides = thermometerSides(start, finish, version);
            assert.ok(
                sides,
                `thermometerSides returned null for start=${formatPoint(start)} finish=${formatPoint(finish)} version=${version}`,
            );
            const startArea = turfArea(sides.start);
            const finishArea = turfArea(sides.finish);
            const relativeError =
                Math.abs(startArea + finishArea - MAP_BOUNDS_AREA) /
                MAP_BOUNDS_AREA;
            assert.ok(
                relativeError <= PARTITION_RELATIVE_TOLERANCE,
                `start=${formatPoint(start)} finish=${formatPoint(finish)} version=${version} ` +
                    `startArea=${startArea} finishArea=${finishArea} boundsArea=${MAP_BOUNDS_AREA} relativeError=${relativeError}`,
            );
        }
    }),
);

propTest(
    "thermometerDistancesMiles agrees with the analytic side",
    property(scenarioGen, ({ start, finish, probe }) => {
        const distances = thermometerDistancesMiles(start, finish, probe);
        assert.ok(
            distances,
            `thermometerDistancesMiles returned null for probe=${formatPoint(probe)}`,
        );
        const gap = Math.abs(distances.finish - distances.start);
        if (gap <= SIDE_MARGIN_MILES) {
            return;
        }
        const expectedSide =
            distances.finish < distances.start ? "finish" : "start";
        const side = thermometerPointSide(start, finish, probe);
        assert.equal(
            side,
            expectedSide,
            `start=${formatPoint(start)} finish=${formatPoint(finish)} probe=${formatPoint(probe)} ` +
                `distances.start=${distances.start} distances.finish=${distances.finish} side=${side}`,
        );
    }),
);
