import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";

import type { MapCoordinates } from "../src/consts/coordinates.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import { landmarkSourceKey } from "../src/utils/landmarkMatching.ts";
import { evaluateMatchingAssistance } from "../src/utils/matchingAssistance.ts";
import {
    captureDistrictMatchingRevision,
    captureMatchingRevision,
    captureMatchingSelectionRevision,
    isMatchingDataRevision,
} from "../src/utils/matchingRevision.ts";

type DistrictGeometry = Polygon | MultiPolygon;
type DistrictProperties = { sup_dist_num: string | number; [key: string]: unknown };
type District = Feature<DistrictGeometry, DistrictProperties>;

const REAL_DISTRICTS = JSON.parse(
    readFileSync(
        new URL("../public/data/sf-supervisor-districts.geojson", import.meta.url),
        "utf8"
    )
) as FeatureCollection<DistrictGeometry, DistrictProperties>;

function square(
    west: number,
    south: number,
    east: number,
    north: number
): Polygon {
    return {
        type: "Polygon",
        coordinates: [[
            [west, south],
            [east, south],
            [east, north],
            [west, north],
            [west, south],
        ]],
    };
}

function district(
    number: number,
    geometry: Polygon,
    extraProperties: Record<string, unknown> = {}
): District {
    return {
        type: "Feature",
        properties: { sup_dist_num: String(number), ...extraProperties },
        geometry,
    };
}

const TWO_DISTRICTS: District[] = [
    district(1, square(0, 0, 1, 1), { sup_dist_name: "DISTRICT 1" }),
    district(2, square(1, 0, 2, 1), { sup_dist_name: "DISTRICT 2" }),
];

const HOSPITALS: MapCoordinates[] = [
    { longitude: 0, latitude: 0, name: "Central Hospital" },
    { longitude: 0, latitude: 2, name: "North Hospital" },
    { longitude: 2, latitude: 0, name: "East Hospital" },
];

function matchingRevision(
    category: MapStatus[keyof MapStatus],
    landmarks: readonly MapCoordinates[] | null,
    districts: readonly District[] | null
): string {
    const revision = captureMatchingRevision(category, { landmarks, districts });
    assert.notEqual(revision, null);
    return revision as string;
}

function hospitalSelection(landmark: MapCoordinates, label?: string) {
    return {
        category: MapStatus.HOSPITALS,
        sourceKey: landmarkSourceKey(MapStatus.HOSPITALS, landmark),
        label,
    };
}

test("landmark revisions are stable for the relevant category and data", () => {
    const first = matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null);
    const reordered = matchingRevision(
        MapStatus.HOSPITALS,
        [...HOSPITALS].reverse(),
        null
    );

    assert.equal(isMatchingDataRevision(first), true);
    assert.equal(first, reordered);
    assert.notEqual(
        first,
        matchingRevision(MapStatus.LIBRARIES, HOSPITALS, null),
        "the selected category belongs to the revision"
    );
    assert.notEqual(
        first,
        matchingRevision(
            MapStatus.HOSPITALS,
            [
                { ...HOSPITALS[0], longitude: 0.5 },
                HOSPITALS[1],
                HOSPITALS[2],
            ],
            null
        ),
        "moving a landmark changes the category revision"
    );
    assert.notEqual(
        first,
        matchingRevision(
            MapStatus.HOSPITALS,
            [{ ...HOSPITALS[0], name: "Renamed" }, HOSPITALS[1], HOSPITALS[2]],
            null
        ),
        "renaming a landmark changes the category revision"
    );
    assert.equal(
        first,
        matchingRevision(
            MapStatus.HOSPITALS,
            HOSPITALS.map(({ longitude, latitude, name }) => ({
                longitude,
                latitude,
                name,
                zoom: 14,
                color: "red",
            })),
            null
        ),
        "display-only fields do not change the map data revision"
    );
});

test("unknown or malformed Matching data has no revision", () => {
    assert.equal(
        captureMatchingRevision(MapStatus.HOSPITALS, { landmarks: [] }),
        null
    );
    assert.equal(
        captureMatchingRevision(MapStatus.HOSPITALS, { landmarks: null }),
        null
    );
    assert.equal(
        captureMatchingRevision(MapStatus.HOSPITALS, {
            landmarks: [{ longitude: Number.NaN, latitude: 0 }],
        }),
        null
    );
    assert.equal(
        captureMatchingRevision(MapStatus.HOSPITALS, {
            landmarks: [
                HOSPITALS[0],
                { ...HOSPITALS[0], name: "Duplicate point" },
            ],
        }),
        null
    );
    assert.equal(captureMatchingRevision(MapStatus.NONE, {}), null);
    assert.equal(captureDistrictMatchingRevision([]), null);
    assert.equal(captureDistrictMatchingRevision(null), null);
    assert.equal(
        isMatchingDataRevision(""),
        false
    );
    assert.equal(isMatchingDataRevision("   "), false);
    assert.equal(isMatchingDataRevision(12), false);
});

test("district revisions cover boundaries but not unrelated map data or labels", () => {
    const base = captureDistrictMatchingRevision(TWO_DISTRICTS);
    assert.notEqual(base, null);
    assert.equal(
        base,
        captureDistrictMatchingRevision([...TWO_DISTRICTS].reverse()),
        "feature order is not a boundary change"
    );
    assert.equal(
        base,
        captureDistrictMatchingRevision(
            TWO_DISTRICTS.map((feature) => ({
                ...feature,
                properties: {
                    ...feature.properties,
                    sup_dist_name: "Renamed district",
                    data_as_of: "2099-01-01",
                },
            }))
        ),
        "boundary metadata does not change the district revision"
    );
    assert.notEqual(
        base,
        captureDistrictMatchingRevision([
            { ...TWO_DISTRICTS[0], geometry: square(0, 0, 1.1, 1) },
            TWO_DISTRICTS[1],
        ]),
        "moving a boundary changes the district revision"
    );
    assert.equal(
        base,
        captureMatchingRevision(MapStatus.SUPERVISOR_DISTRICTS, {
            districts: { features: TWO_DISTRICTS },
            landmarks: HOSPITALS,
        }),
        "capture selects the relevant dataset for the category"
    );
    assert.equal(
        matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null),
        matchingRevision(
            MapStatus.HOSPITALS,
            HOSPITALS,
            [district(9, square(10, 10, 11, 11))]
        ),
        "district changes do not affect a landmark category revision"
    );
    assert.equal(
        base,
        captureMatchingRevision(MapStatus.SUPERVISOR_DISTRICTS, {
            districts: TWO_DISTRICTS,
            landmarks: [{ longitude: 99, latitude: 99 }],
        }),
        "landmark changes do not affect the district revision"
    );
});

test("the vendored district file has a stable, order-independent revision", () => {
    const revision = captureDistrictMatchingRevision(REAL_DISTRICTS);
    assert.notEqual(revision, null);
    assert.equal(isMatchingDataRevision(revision), true);
    assert.equal(
        revision,
        captureDistrictMatchingRevision([...REAL_DISTRICTS.features].reverse())
    );
});

test("selection capture claims a revision only when the exact selection resolves", () => {
    const mapData = {
        landmarks: HOSPITALS,
        districts: TWO_DISTRICTS,
    };
    const revision = matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null);
    const override = { longitude: 50, latitude: 50, name: "Missing Hospital" };

    assert.equal(
        captureMatchingSelectionRevision(hospitalSelection(HOSPITALS[2]), mapData),
        revision,
        "a manual override uses the revision of the category data used to choose it"
    );
    assert.equal(
        captureMatchingSelectionRevision(hospitalSelection(override), mapData),
        null,
        "an unresolved selection cannot claim a known revision"
    );
    assert.equal(
        captureMatchingSelectionRevision(
            { category: MapStatus.NONE, sourceKey: "landmark:0:0:0" },
            mapData
        ),
        null
    );
    assert.equal(
        captureMatchingSelectionRevision(
            { category: MapStatus.SUPERVISOR_DISTRICTS, sourceKey: "district-2" },
            mapData
        ),
        captureDistrictMatchingRevision(TWO_DISTRICTS)
    );
});

test("landmark evaluation uses the exact selection key and renders the category", () => {
    const selectedLandmark = HOSPITALS[2];
    const revision = matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null);
    const result = evaluateMatchingAssistance({
        category: MapStatus.HOSPITALS,
        sourceKey: landmarkSourceKey(MapStatus.HOSPITALS, selectedLandmark),
        label: "Manual East Hospital override",
        questionRevision: revision,
        mapData: { landmarks: HOSPITALS },
        hiderPoint: {
            longitude: selectedLandmark.longitude,
            latitude: selectedLandmark.latitude,
        },
    });

    assert.equal(result.reason, null);
    assert.equal(result.suggestion, "same");
    assert.equal(result.label, "Manual East Hospital override");
    assert.ok(result.selection);
    assert.equal(result.selection.kind, "landmark");
    assert.equal(result.selection.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, selectedLandmark));
    assert.deepEqual(result.selection.point, {
        longitude: selectedLandmark.longitude,
        latitude: selectedLandmark.latitude,
    });
    assert.equal(result.features.length, HOSPITALS.length);
    assert.deepEqual(
        result.features.filter((feature) => feature.selected).map((f) => f.sourceKey),
        [landmarkSourceKey(MapStatus.HOSPITALS, selectedLandmark)]
    );
});

test("an unresolved landmark selection is not replaced by another landmark", () => {
    const revision = matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null);
    const missing = { longitude: 50, latitude: 50, name: "Missing Hospital" };
    const result = evaluateMatchingAssistance({
        category: MapStatus.HOSPITALS,
        sourceKey: landmarkSourceKey(MapStatus.HOSPITALS, missing),
        label: "Missing Hospital",
        questionRevision: revision,
        mapData: { landmarks: HOSPITALS },
        hiderPoint: { longitude: 0.01, latitude: 0.01 },
    });

    assert.equal(result.reason, "unresolved-selection");
    assert.equal(result.suggestion, null);
    assert.equal(result.selection, null);
    assert.equal(result.label, "Missing Hospital");
    assert.equal(result.features.length, HOSPITALS.length);
    assert.equal(result.features.some((feature) => feature.selected), false);
});

test("district evaluation returns exact boundaries and reports unusable data", () => {
    const revision = captureDistrictMatchingRevision(TWO_DISTRICTS) as string;
    const resolution = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-2",
        questionRevision: revision,
        mapData: { districts: TWO_DISTRICTS },
        hiderPoint: { longitude: 0.5, latitude: 0.5 },
    });

    assert.equal(resolution.reason, null);
    assert.equal(resolution.label, "District 2");
    assert.equal(resolution.suggestion, "different");
    assert.ok(resolution.selection);
    assert.equal(resolution.selection.kind, "district");
    assert.equal(resolution.selection.districtNumber, 2);
    assert.deepEqual(resolution.selection.geometry, square(1, 0, 2, 1));
    assert.equal(resolution.features.length, 2);
    assert.deepEqual(
        resolution.features.filter((feature) => feature.selected).map((f) => f.sourceKey),
        ["district-2"]
    );

    const missing = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-9",
        label: "District 9 override",
        questionRevision: revision,
        mapData: { districts: TWO_DISTRICTS },
        hiderPoint: { longitude: 0.5, latitude: 0.5 },
    });
    assert.equal(missing.reason, "unresolved-selection");
    assert.equal(missing.suggestion, null);
    assert.equal(missing.selection, null);
    assert.equal(missing.label, "District 9 override");
    assert.equal(missing.features.length, 2);

    const unsupported = evaluateMatchingAssistance({
        category: MapStatus.NONE,
        sourceKey: "district-1",
        questionRevision: revision,
        mapData: { districts: TWO_DISTRICTS },
        hiderPoint: { longitude: 0.5, latitude: 0.5 },
    });
    assert.equal(unsupported.reason, "unsupported-category");
    assert.deepEqual(unsupported.features, []);
    const noData = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-1",
        questionRevision: revision,
        mapData: { districts: [] },
        hiderPoint: { longitude: 0.5, latitude: 0.5 },
    });
    assert.equal(noData.reason, "missing-map-data");
    assert.deepEqual(noData.features, []);
    assert.equal(noData.selection, null);
    assert.equal(noData.localRevision, null);
});

test("a matching-revision landmark question suggests Same or Different", () => {
    const revision = matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null);
    const nearCentral = { longitude: 0.01, latitude: 0.01 };

    const same = evaluateMatchingAssistance({
        ...hospitalSelection(HOSPITALS[0], "Central Hospital"),
        questionRevision: revision,
        mapData: { landmarks: HOSPITALS },
        hiderPoint: nearCentral,
    });
    assert.equal(same.suggestion, "same");
    assert.equal(same.reason, null);
    assert.equal(same.explanation, null);
    assert.equal(same.requiresManualChoice, false);
    assert.equal(same.selection?.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[0]));
    assert.equal(same.hiderMatch?.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[0]));

    const different = evaluateMatchingAssistance({
        ...hospitalSelection(HOSPITALS[1], "North Hospital"),
        questionRevision: revision,
        mapData: { landmarks: HOSPITALS },
        hiderPoint: nearCentral,
    });
    assert.equal(different.suggestion, "different");
    assert.equal(different.reason, null);
    assert.equal(different.selection?.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[1]));
    assert.equal(different.hiderMatch?.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[0]));
    assert.equal(
        different.features.filter((feature) => feature.selected)[0]?.sourceKey,
        landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[1])
    );
});

test("district containment drives Same, Different, shared-boundary and outside cases", () => {
    const revision = captureDistrictMatchingRevision(TWO_DISTRICTS) as string;
    const insideFirst = { longitude: 0.5, latitude: 0.5 };
    const mapData = { districts: TWO_DISTRICTS };

    const same = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-1",
        questionRevision: revision,
        mapData,
        hiderPoint: insideFirst,
    });
    assert.equal(same.suggestion, "same");
    assert.equal(same.hiderMatch?.sourceKey, "district-1");

    const different = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-2",
        label: "District 2",
        questionRevision: revision,
        mapData,
        hiderPoint: insideFirst,
    });
    assert.equal(different.suggestion, "different");
    assert.equal(different.hiderMatch?.sourceKey, "district-1");

    const shared = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-1",
        questionRevision: revision,
        mapData,
        hiderPoint: { longitude: 1, latitude: 0.5 },
    });
    assert.equal(shared.suggestion, null);
    assert.equal(shared.requiresManualChoice, true);
    assert.equal(shared.reason, "shared-district-boundary");
    assert.equal(shared.hiderMatch, null);
    assert.match(shared.explanation ?? "", /District 1/);
    assert.match(shared.explanation ?? "", /District 2/);
    assert.equal(shared.features.length, 2);

    const outside = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-1",
        questionRevision: revision,
        mapData,
        hiderPoint: { longitude: 5, latitude: 5 },
    });
    assert.equal(outside.suggestion, null);
    assert.equal(outside.reason, "outside-district-coverage");
    assert.equal(outside.hiderMatch, null);
    assert.ok((outside.explanation ?? "").length > 0);
    assert.equal(outside.requiresManualChoice, true);
});

test("revision mismatch and unknown revisions block a suggestion even when selection resolves", () => {
    const localRevision = matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null);
    const changedRevision = matchingRevision(
        MapStatus.HOSPITALS,
        [
            HOSPITALS[0],
            HOSPITALS[1],
            { ...HOSPITALS[2], longitude: 2.5 },
        ],
        null
    );
    const input = {
        ...hospitalSelection(HOSPITALS[0], "Central Hospital"),
        mapData: { landmarks: HOSPITALS },
        hiderPoint: { longitude: 0.01, latitude: 0.01 },
    };

    const mismatch = evaluateMatchingAssistance({
        ...input,
        questionRevision: changedRevision,
    });
    assert.equal(mismatch.suggestion, null);
    assert.equal(mismatch.reason, "revision-mismatch");
    assert.equal(mismatch.requiresManualChoice, true);
    assert.equal(mismatch.selection?.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[0]));
    assert.ok(mismatch.hiderMatch);
    assert.ok((mismatch.explanation ?? "").length > 0);

    const unknown = evaluateMatchingAssistance({
        ...input,
        questionRevision: null,
    });
    assert.equal(unknown.suggestion, null);
    assert.equal(unknown.reason, "unknown-revision");
    assert.equal(unknown.requiresManualChoice, true);
    assert.equal(unknown.selection?.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[0]));

    const blank = evaluateMatchingAssistance({
        ...input,
        questionRevision: "   ",
    });
    assert.equal(blank.reason, "unknown-revision");

    const unrelated = evaluateMatchingAssistance({
        ...input,
        questionRevision: matchingRevision(
            MapStatus.HOSPITALS,
            HOSPITALS,
            [district(9, square(10, 10, 11, 11))]
        ),
        mapData: {
            landmarks: HOSPITALS,
            districts: TWO_DISTRICTS,
        },
    });
    assert.equal(unrelated.questionRevision, localRevision);
    assert.equal(unrelated.suggestion, "same");
});

test("a matching revision still blocks an unresolved selection without substituting another", () => {
    const revision = matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null);
    const missing = { longitude: 50, latitude: 50, name: "Missing Hospital" };
    const result = evaluateMatchingAssistance({
        ...hospitalSelection(missing, "Missing Hospital"),
        questionRevision: revision,
        mapData: { landmarks: HOSPITALS },
        hiderPoint: { longitude: 0.01, latitude: 0.01 },
    });

    assert.equal(result.suggestion, null);
    assert.equal(result.reason, "unresolved-selection");
    assert.equal(result.selection, null);
    assert.equal(result.label, "Missing Hospital");
    assert.match(result.explanation ?? "", /Missing Hospital/);
    assert.equal(result.requiresManualChoice, true);
    assert.equal(result.hiderMatch?.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[0]));
});

test("tied nearest landmarks are inconclusive and explain the tie", () => {
    const tiedLandmarks: MapCoordinates[] = [
        { longitude: 0, latitude: 1, name: "North Library" },
        { longitude: 0, latitude: -1, name: "South Library" },
    ];
    const revision = matchingRevision(MapStatus.LIBRARIES, tiedLandmarks, null);
    const result = evaluateMatchingAssistance({
        category: MapStatus.LIBRARIES,
        sourceKey: landmarkSourceKey(MapStatus.LIBRARIES, tiedLandmarks[0]),
        label: "North Library",
        questionRevision: revision,
        mapData: { landmarks: tiedLandmarks },
        hiderPoint: { longitude: 0, latitude: 0 },
    });

    assert.equal(result.suggestion, null);
    assert.equal(result.reason, "tied-nearest-landmarks");
    assert.equal(result.hiderMatch, null);
    assert.equal(result.selection?.sourceKey, landmarkSourceKey(MapStatus.LIBRARIES, tiedLandmarks[0]));
    assert.equal(result.features.length, 2);
    assert.match(result.explanation ?? "", /North Library/);
    assert.match(result.explanation ?? "", /South Library/);
    assert.equal(result.requiresManualChoice, true);
});

test("missing pins, missing data and unsupported categories explain why", () => {
    const revision = matchingRevision(MapStatus.HOSPITALS, HOSPITALS, null);
    const selection = hospitalSelection(HOSPITALS[0], "Central Hospital");

    const noPin = evaluateMatchingAssistance({
        ...selection,
        questionRevision: revision,
        mapData: { landmarks: HOSPITALS },
        hiderPoint: null,
    });
    assert.equal(noPin.suggestion, null);
    assert.equal(noPin.reason, "missing-pin");
    assert.equal(noPin.hiderMatch, null);
    assert.equal(noPin.selection?.sourceKey, landmarkSourceKey(MapStatus.HOSPITALS, HOSPITALS[0]));
    assert.equal(noPin.features.length, HOSPITALS.length);
    assert.equal(noPin.requiresManualChoice, true);
    assert.ok((noPin.explanation ?? "").length > 0);

    const noData = evaluateMatchingAssistance({
        ...selection,
        questionRevision: revision,
        mapData: { landmarks: [] },
        hiderPoint: { longitude: 0, latitude: 0 },
    });
    assert.equal(noData.suggestion, null);
    assert.equal(noData.reason, "missing-map-data");
    assert.equal(noData.localRevision, null);
    assert.equal(noData.selection, null);
    assert.equal(noData.hiderMatch, null);
    assert.deepEqual(noData.features, []);
    assert.equal(noData.requiresManualChoice, true);
    assert.ok((noData.explanation ?? "").length > 0);

    const unsupported = evaluateMatchingAssistance({
        category: MapStatus.NONE,
        sourceKey: "district-1",
        questionRevision: revision,
        mapData: { districts: TWO_DISTRICTS },
        hiderPoint: { longitude: 0.5, latitude: 0.5 },
    });
    assert.equal(unsupported.suggestion, null);
    assert.equal(unsupported.reason, "unsupported-category");
    assert.equal(unsupported.requiresManualChoice, true);
    assert.ok((unsupported.explanation ?? "").length > 0);
});

test("the vendored districts resolve and compare from a confirmed pin", () => {
    const revision = captureDistrictMatchingRevision(REAL_DISTRICTS) as string;
    const mapData = { districts: REAL_DISTRICTS };
    const district5 = { longitude: -122.41577, latitude: 37.77976 };
    const district6 = { longitude: -122.41577, latitude: 37.77776 };

    const same = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-5",
        label: "District 5",
        questionRevision: revision,
        mapData,
        hiderPoint: district5,
    });
    assert.equal(same.suggestion, "same");
    assert.equal(same.selection?.sourceKey, "district-5");
    assert.equal(same.hiderMatch?.sourceKey, "district-5");
    assert.equal(same.features.length, 11);

    const different = evaluateMatchingAssistance({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-5",
        label: "District 5",
        questionRevision: revision,
        mapData,
        hiderPoint: district6,
    });
    assert.equal(different.suggestion, "different");
    assert.equal(different.selection?.sourceKey, "district-5");
    assert.equal(different.hiderMatch?.sourceKey, "district-6");
});
