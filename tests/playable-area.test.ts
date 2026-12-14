import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
    area as turfArea,
    booleanPointInPolygon,
    booleanValid,
    bbox,
    centroid,
} from "@turf/turf";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";

import {
    loadPlayableArea,
    playableAreaUrl,
    validatePlayableArea,
} from "../src/utils/playableArea.ts";
import { searchAreaForClues } from "../src/utils/clues.ts";

type PlayableGeometry = Polygon | MultiPolygon;

const SQUARE_METERS_PER_SQUARE_MILE = 2_589_988.110336;
const DATA_URL = new URL("../public/data/sf-playable-area.geojson", import.meta.url);
const DISTRICTS_URL = new URL(
    "../public/data/sf-supervisor-districts.geojson",
    import.meta.url
);

const playable = JSON.parse(
    readFileSync(DATA_URL, "utf8")
) as Feature<PlayableGeometry>;
const districts = JSON.parse(
    readFileSync(DISTRICTS_URL, "utf8")
) as FeatureCollection<PlayableGeometry>;

function squareMiles(geometry: PlayableGeometry): number {
    return turfArea(geometry) / SQUARE_METERS_PER_SQUARE_MILE;
}

test("the vendored playable area is a valid single San Francisco polygon", () => {
    const geometry = validatePlayableArea(playable);
    assert.equal(geometry.type, "MultiPolygon");
    assert.ok(booleanValid(playable));
});

test("the playable area covers the populated city and excludes neighboring land", () => {
    const geometry = validatePlayableArea(playable);

    const inside: Array<[name: string, position: [number, number]]> = [
        ["Ferry Building", [-122.3937, 37.7955]],
        ["Golden Gate Park", [-122.486, 37.769]],
        ["Castro Theatre", [-122.435, 37.762]],
        ["Bayview Opera House", [-122.39, 37.73]],
        ["Treasure Island", [-122.371, 37.823]],
    ];
    for (const [name, position] of inside) {
        assert.equal(
            booleanPointInPolygon(position, geometry),
            true,
            `${name} should be inside the playable area`
        );
    }

    const outside: Array<[name: string, position: [number, number]]> = [
        ["Oakland", [-122.2711, 37.8044]],
        ["Daly City", [-122.4702, 37.6879]],
        ["Sausalito", [-122.4853, 37.8591]],
        ["Pacific Ocean", [-122.6, 37.75]],
    ];
    for (const [name, position] of outside) {
        assert.equal(
            booleanPointInPolygon(position, geometry),
            false,
            `${name} should be outside the playable area`
        );
    }
});

test("the playable area matches the independently known San Francisco land area", () => {
    const geometry = validatePlayableArea(playable);
    // The City and County of San Francisco has about 46.9 square miles of land.
    assert.ok(
        Math.abs(squareMiles(geometry) - 46.9) < 1,
        `unexpected playable area: ${squareMiles(geometry)} square miles`
    );

    const [[west, south], [east, north]] = [
        [bbox(geometry)[0], bbox(geometry)[1]],
        [bbox(geometry)[2], bbox(geometry)[3]],
    ];
    assert.ok(west < -122.51 && west > -122.52);
    assert.ok(east > -122.36 && east < -122.35);
    assert.ok(south < 37.71 && south > 37.70);
    assert.ok(north > 37.83 && north < 37.84);
});

test("the playable area is the union of the vendored supervisor districts", () => {
    const geometry = validatePlayableArea(playable);
    const districtArea = districts.features.reduce(
        (total, feature) => total + squareMiles(feature.geometry),
        0
    );

    assert.ok(
        Math.abs(districtArea - squareMiles(geometry)) < 0.01,
        `districts cover ${districtArea} square miles, playable area is ` +
            `${squareMiles(geometry)}`
    );

    // Every district must lie inside the playable area, so deductions and
    // matching regions can never reach beyond the measured boundary.
    for (const feature of districts.features) {
        const polygons = feature.geometry.type === "Polygon"
            ? [feature.geometry.coordinates]
            : feature.geometry.coordinates;
        for (const coordinates of polygons) {
            const [longitude, latitude] = centroid({
                type: "Feature",
                properties: {},
                geometry: { type: "Polygon", coordinates },
            }).geometry.coordinates;
            assert.equal(
                booleanPointInPolygon([longitude, latitude], geometry),
                true
            );
        }
    }
});

test("deductions clip to the vendored playable area, not a viewport", () => {
    const geometry = validatePlayableArea(playable);
    const wholeCity = searchAreaForClues([], geometry);
    assert.ok(wholeCity.area);
    assert.ok(
        Math.abs(squareMiles(wholeCity.area) - squareMiles(geometry)) < 1e-4
    );

    const oceanRadar = searchAreaForClues(
        [{
            id: "ocean",
            label: "Ocean",
            kind: "radar",
            answer: "keep",
            enabled: true,
            center: { longitude: -122.6, latitude: 37.75 },
            radiusMiles: 1,
        }],
        geometry
    );
    assert.equal(oceanRadar.area, null);
});

test("the loader URL respects the app's Vite base path", () => {
    assert.equal(
        playableAreaUrl("/jetlag-helper/"),
        "/jetlag-helper/data/sf-playable-area.geojson"
    );
});

test("the loader fetches and validates the local playable area", async () => {
    let requested = "";
    const fakeFetch = (async (url: string | URL | Request) => {
        requested = String(url);
        return new Response(JSON.stringify(playable), { status: 200 });
    }) as typeof fetch;

    const geometry = await loadPlayableArea("/data/playable.geojson", fakeFetch);

    assert.equal(requested, "/data/playable.geojson");
    assert.equal(geometry.type, "MultiPolygon");
});

test("the loader reports HTTP failures", async () => {
    const fakeFetch = (async () => new Response("missing", { status: 404 })) as typeof fetch;

    await assert.rejects(
        () => loadPlayableArea("/data/playable.geojson", fakeFetch),
        /404/
    );
});

test("validation rejects malformed playable geometry", () => {
    assert.throws(() => validatePlayableArea({ type: "Feature" }), /geometry/);
    assert.throws(
        () =>
            validatePlayableArea({
                type: "Feature",
                properties: {},
                geometry: { type: "Point", coordinates: [0, 0] },
            }),
        /geometry/
    );
    assert.throws(
        () =>
            validatePlayableArea({
                type: "Feature",
                properties: {},
                geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [0, 0]]] },
            }),
        /geometry/
    );
});
