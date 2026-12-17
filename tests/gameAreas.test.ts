import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { coordEach, distance } from "@turf/turf";
import { areaContains, type Clue } from "../src/utils/clues.ts";
import { AQUARIUMS } from "../src/consts/coordinates.ts";
import { voronoiCells } from "../src/utils/voronoi.ts";
import { deriveGameAreas } from "../src/utils/gameAreas.ts";
import { TEST_PLAYABLE_AREA } from "./playableFixture.ts";

const PLAYABLE = TEST_PLAYABLE_AREA;
const city = JSON.parse(readFileSync(new URL("../public/data/sf-playable-area.geojson", import.meta.url), "utf8")).geometry;

test("excluding Aquarium of the Bay shades southwest Treasure Island inside the radar", () => {
    const inside = { ...radar("inside", [-122.3932525966239, 37.779958546119424], "keep"), radiusMiles: 3 };
    const ring = voronoiCells(AQUARIUMS)[1]!.map(p => [p.longitude, p.latitude]);
    const matching: Clue = {
        id: "bay", label: "Aquarium of the Bay", enabled: true, kind: "matching", answer: "exclude",
        area: { type: "Polygon", coordinates: [ring] },
    };
    const point = { longitude: -122.371, latitude: 37.8185 };
    const { eliminated } = deriveGameAreas([inside, matching], city);
    assert.ok(eliminated && areaContains(eliminated, point));
});

function radar(id: string, center: [number, number], answer: "keep" | "exclude"): Clue {
    return {
        id,
        kind: "radar",
        label: id,
        center: { longitude: center[0], latitude: center[1] },
        radiusMiles: 1,
        answer,
        enabled: true,
        answeredAt: "2026-01-01T10:00:00.000Z",
    };
}

test("radar shading leaves no coastline slivers inside the circle on Treasure Island", () => {
    // Both centers display identically in the clue log but cross the shore differently.
    const centers: [number, number][] = [[-122.39335, 37.77989], [-122.3933466, 37.7798935]];
    for (const center of centers) {
        const clue = { ...radar("inside", center, "keep"), radiusMiles: 3 };
        const { eliminated } = deriveGameAreas([clue], city);
        assert.ok(eliminated);
        coordEach(eliminated, (point) => {
            // Allow for the straight segments between points on the radar circle.
            assert.ok(distance(center, point, { units: "miles" }) >= 2.999, `Unexpected shading at ${point}`);
        });
    }
});

test("a game without enabled clues keeps the whole playable area", () => {
    const areas = deriveGameAreas([], PLAYABLE);
    assert.ok(areas.searchArea);
    assert.equal(areas.remaining, 1);
    assert.equal(areas.history?.newestFirst.length, 0);
    assert.equal(areas.conflictCauseId, null);
    assert.equal(areas.conflictingClueIds.length, 0);
    assert.equal(areas.hasActiveClues, false);
    assert.equal(areas.eliminated, null);
});

test("a recorded answer narrows the area and contributes an eliminated region", () => {
    const clue = radar("kept", [-122.43, 37.76], "keep");
    const areas = deriveGameAreas([clue], PLAYABLE);
    assert.ok(areas.remaining !== null && areas.remaining < 1 && areas.remaining > 0);
    assert.ok(areas.eliminated);
    assert.equal(areas.history?.newestFirst.length, 1);
    assert.equal(areas.hasActiveClues, true);
    assert.equal(areas.conflictCauseId, null);
    assert.equal(
        areas.archivedRemainingFraction,
        areas.remaining
    );
});

test("an empty area reports the first conflicting clue and archives as zero", () => {
    // Two disjoint one-mile disks cannot both contain the hider.
    const first = radar("first", [-122.43, 37.76], "keep");
    const second: Clue = {
        ...radar("second", [-122.2, 37.5], "keep"),
        answeredAt: "2026-01-01T10:05:00.000Z",
    };
    const areas = deriveGameAreas([first, second], PLAYABLE);
    assert.equal(areas.searchArea, null);
    assert.equal(areas.remaining, null);
    assert.equal(areas.eliminated, null);
    assert.equal(areas.conflictCauseId, "second");
    // Only the answer whose removal restores an area is called conflicting.
    assert.deepEqual(areas.conflictingClueIds, ["second"]);
    assert.equal(areas.history?.newestFirst[0].clue.id, "second");
    assert.equal(areas.archivedRemainingFraction, 0);
});

test("without enabled answers the archive keeps an unknown remainder", () => {
    const disabled: Clue = {
        ...radar("off", [-122.43, 37.76], "keep"),
        enabled: false,
    };
    const areas = deriveGameAreas([disabled], PLAYABLE);
    assert.equal(areas.remaining, 1);
    assert.equal(areas.hasActiveClues, false);
    assert.equal(areas.archivedRemainingFraction, 1);
});
