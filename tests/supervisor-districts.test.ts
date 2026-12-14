import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { area, booleanPointInPolygon, booleanValid, featureCollection, intersect } from "@turf/turf";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";

import {
    SUPERVISOR_DISTRICT_COUNT,
    loadSupervisorDistricts,
    supervisorDistrictsUrl,
    validateSupervisorDistricts,
} from "../src/utils/supervisorDistricts.ts";

type DistrictGeometry = Polygon | MultiPolygon;

type DistrictProperties = {
    sup_dist_num: string;
    sup_dist: string;
    sup_dist_name: string;
    sup_name: string;
    data_as_of: string;
};

type DistrictFeature = Feature<DistrictGeometry, DistrictProperties>;

const DATA_URL = new URL(
    "../public/data/sf-supervisor-districts.geojson",
    import.meta.url
);

const DISTRICTS = JSON.parse(
    readFileSync(DATA_URL, "utf8")
) as FeatureCollection<DistrictGeometry, DistrictProperties>;

// One well-known, unambiguous location in each district, 1 through 11.
// Treasure Island is also a District 6 polygon separate from the mainland.
const LANDMARKS: Array<[name: string, position: [number, number], district: number]> = [
    ["Clement Street & 6th Avenue", [-122.4645, 37.7825], 1],
    ["Marina Green", [-122.445, 37.805], 2],
    ["Washington Square", [-122.41, 37.8], 3],
    ["Golden Gate Park", [-122.486, 37.769], 4],
    ["Haight Street & Ashbury Street", [-122.446, 37.77], 5],
    ["Moscone Center", [-122.4014, 37.7842], 6],
    ["Treasure Island", [-122.371, 37.823], 6],
    ["West Portal", [-122.47, 37.74], 7],
    ["Castro Theatre", [-122.435, 37.762], 8],
    ["Mission Street & 24th Street", [-122.418, 37.752], 9],
    ["Bayview Opera House", [-122.39, 37.73], 10],
    ["Excelsior", [-122.45, 37.72], 11],
];

const SF_BOUNDS = {
    west: -122.55,
    south: 37.68,
    east: -122.3,
    north: 37.85,
};

function districtNumber(feature: DistrictFeature): number {
    return Number(feature.properties.sup_dist_num);
}

function polygons(feature: DistrictFeature): number[][][][] {
    return feature.geometry.type === "Polygon"
        ? [feature.geometry.coordinates]
        : feature.geometry.coordinates;
}

test("the vendored file is a valid 11-district GeoJSON collection", () => {
    assert.equal(DISTRICTS.type, "FeatureCollection");
    assert.equal(DISTRICTS.features.length, SUPERVISOR_DISTRICT_COUNT);
    assert.equal(validateSupervisorDistricts(DISTRICTS), DISTRICTS);

    const numbers = DISTRICTS.features
        .map((feature) => districtNumber(feature as DistrictFeature))
        .sort((a, b) => a - b);
    assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

test("every district has current source metadata", () => {
    for (const rawFeature of DISTRICTS.features) {
        const feature = rawFeature as DistrictFeature;
        const number = districtNumber(feature);
        const { sup_dist, sup_dist_name, sup_name, data_as_of } = feature.properties;

        assert.equal(Number(sup_dist), number);
        assert.match(sup_dist_name, new RegExp(`DISTRICT ${number}$`));
        assert.ok(sup_name.trim().length > 0, `District ${number} has no supervisor name`);
        assert.ok(
            Number.isFinite(Date.parse(data_as_of)),
            `District ${number} has an invalid data_as_of timestamp`
        );
    }
});

test("every district boundary is closed, finite, in San Francisco, and valid", () => {
    for (const rawFeature of DISTRICTS.features) {
        const feature = rawFeature as DistrictFeature;
        const number = districtNumber(feature);

        assert.ok(booleanValid(feature), `District ${number} is not a valid polygon`);

        for (const polygon of polygons(feature)) {
            assert.ok(polygon.length > 0, `District ${number} has an empty polygon`);
            for (const ring of polygon) {
                assert.ok(ring.length >= 4, `District ${number} has a ring with fewer than 4 points`);
                assert.deepEqual(
                    ring[0],
                    ring[ring.length - 1],
                    `District ${number} has an unclosed ring`
                );
                for (const position of ring) {
                    const [longitude, latitude] = position;
                    assert.ok(
                        Number.isFinite(longitude) && Number.isFinite(latitude),
                        `District ${number} has a non-finite coordinate`
                    );
                    assert.ok(
                        longitude >= SF_BOUNDS.west &&
                            longitude <= SF_BOUNDS.east &&
                            latitude >= SF_BOUNDS.south &&
                            latitude <= SF_BOUNDS.north,
                        `District ${number} has a coordinate outside San Francisco`
                    );
                }
            }
        }
    }
});

test("district boundaries do not overlap", () => {
    const features = DISTRICTS.features as DistrictFeature[];
    for (let i = 0; i < features.length; i++) {
        for (let j = i + 1; j < features.length; j++) {
            const overlap = intersect(featureCollection([features[i], features[j]]));
            if (overlap) {
                assert.ok(
                    area(overlap) < 1,
                    `Districts ${districtNumber(features[i])} and ` +
                        `${districtNumber(features[j])} overlap`
                );
            }
        }
    }
});

test("known San Francisco landmarks fall in the expected districts", () => {
    const covered = new Set<number>();

    for (const [name, position, expected] of LANDMARKS) {
        const matches = DISTRICTS.features.filter((rawFeature) =>
            booleanPointInPolygon(position, rawFeature as DistrictFeature)
        );
        assert.equal(matches.length, 1, `${name} should be in exactly one district`);

        const actual = districtNumber(matches[0] as DistrictFeature);
        assert.equal(actual, expected, `${name} should be in district ${expected}`);
        covered.add(actual);
    }

    assert.deepEqual(
        [...covered].sort((a, b) => a - b),
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        "the landmark fixtures should cover every district"
    );
});

test("the loader URL respects the app's Vite base path", () => {
    assert.equal(
        supervisorDistrictsUrl("/jetlag-helper/"),
        "/jetlag-helper/data/sf-supervisor-districts.geojson"
    );
});

test("the loader fetches and validates the local collection", async () => {
    let requested = "";
    const fakeFetch = (async (url: string | URL | Request) => {
        requested = String(url);
        return new Response(JSON.stringify(DISTRICTS), { status: 200 });
    }) as typeof fetch;

    const loaded = await loadSupervisorDistricts("/data/districts.geojson", fakeFetch);

    assert.equal(requested, "/data/districts.geojson");
    assert.equal(loaded.features.length, SUPERVISOR_DISTRICT_COUNT);
});

test("the loader reports HTTP failures", async () => {
    const fakeFetch = (async () => new Response("missing", { status: 404 })) as typeof fetch;

    await assert.rejects(
        () => loadSupervisorDistricts("/data/districts.geojson", fakeFetch),
        /404/
    );
});

test("validation rejects an incomplete collection", () => {
    assert.throws(
        () => validateSupervisorDistricts({ type: "FeatureCollection", features: [] }),
        /Expected 11 supervisor districts/
    );
});
