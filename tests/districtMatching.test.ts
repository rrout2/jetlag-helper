import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";

import { MapStatus } from "../src/consts/mapLayers.ts";
import {
    districtCandidate,
    districtCandidateForSelection,
    districtContaining,
    districtLabel,
    districtNumber,
    districtSourceKey,
} from "../src/utils/districtMatching.ts";

type DistrictGeometry = Polygon | MultiPolygon;
type DistrictProperties = { sup_dist_num: string };

const DISTRICTS = JSON.parse(
    readFileSync(new URL("../public/data/sf-supervisor-districts.geojson", import.meta.url), "utf8")
) as FeatureCollection<DistrictGeometry, DistrictProperties>;

const FEATURES = DISTRICTS.features as Array<Feature<DistrictGeometry, DistrictProperties>>;

// A pair of points about 100 m apart on either side of the boundary between
// Districts 5 and 6, checked against the vendored source file.
const DISTRICT_5 = { longitude: -122.41577, latitude: 37.77976 };
const DISTRICT_6 = { longitude: -122.41577, latitude: 37.77776 };
// East of the Embarcadero: inside the city viewport but in no district.
const NO_DISTRICT = { longitude: -122.375, latitude: 37.775 };

function featureFor(number: number) {
    const feature = FEATURES.find(
        (candidate) => districtNumber(candidate) === number
    );
    assert.ok(feature, `expected the vendored data to contain District ${number}`);
    return feature;
}

test("district selection uses containment, not the nearest landmark or centroid", () => {
    const north = districtCandidate(FEATURES, DISTRICT_5);
    const south = districtCandidate(FEATURES, DISTRICT_6);

    assert.ok(north);
    assert.ok(south);
    assert.equal(north.label, "District 5");
    assert.equal(south.label, "District 6");
    assert.notEqual(north.sourceKey, south.sourceKey);
    assert.deepEqual(north.area, featureFor(5).geometry);
    assert.deepEqual(south.area, featureFor(6).geometry);
});

test("the containing district names itself without a misleading distance", () => {
    const candidate = districtCandidate(FEATURES, DISTRICT_6);

    assert.ok(candidate);
    assert.equal(candidate.layer, MapStatus.SUPERVISOR_DISTRICTS);
    assert.equal(candidate.distanceMiles, null);
    assert.deepEqual(candidate.point, DISTRICT_6);
});

test("a point outside every district proposes nothing", () => {
    assert.equal(districtContaining(FEATURES, NO_DISTRICT), null);
    assert.equal(districtCandidate(FEATURES, NO_DISTRICT), null);
    assert.equal(districtCandidate(FEATURES, null), null);
    assert.equal(districtCandidate([], DISTRICT_6), null);
});

test("an explicit district override wins even when the point is elsewhere", () => {
    const candidate = districtCandidateForSelection(
        FEATURES,
        DISTRICT_6,
        districtSourceKey(9)
    );

    assert.ok(candidate);
    assert.equal(candidate.label, "District 9");
    assert.equal(candidate.sourceKey, "district-9");
    assert.deepEqual(candidate.area, featureFor(9).geometry);
    assert.equal(candidate.distanceMiles, null);
    assert.deepEqual(candidate.point, DISTRICT_6);
});

test("unknown or malformed district selections yield no candidate", () => {
    assert.equal(
        districtCandidateForSelection(FEATURES, DISTRICT_6, "district-99"),
        null
    );
    assert.equal(
        districtCandidateForSelection(FEATURES, DISTRICT_6, "landmark:6:0:0"),
        null
    );
    assert.equal(districtCandidateForSelection([], DISTRICT_6, "district-6"), null);
});

test("district keys and labels are stable for the draft and saved clue", () => {
    const feature = featureFor(6);
    assert.equal(districtNumber(feature), 6);
    assert.equal(districtSourceKey(6), "district-6");
    assert.equal(districtLabel(6), "District 6");
    assert.equal(districtNumber({ properties: { sup_dist_num: "six" } }), null);
});
