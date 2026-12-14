import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { loadSavedState, saveState } from "../src/utils/saveState.ts";
import { areaContains, searchAreaForClues } from "../src/utils/clues.ts";
import { TEST_PLAYABLE_AREA as PLAYABLE } from "./playableFixture.ts";

function useStorage(t: TestContext, initial: object) {
    const key = "jetlag-helper-state";
    const stored = new Map([[key, JSON.stringify(initial)]]);
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
            getItem: (name: string) => stored.get(name) ?? null,
            setItem: (name: string, value: string) => { stored.set(name, value); },
        },
    });
    t.after(() => {
        if (original) Object.defineProperty(globalThis, "localStorage", original);
        else Reflect.deleteProperty(globalThis, "localStorage");
    });
    return stored;
}

test("version 1 eliminations migrate to editable clues and round-trip", (t) => {
    const west = -122.51;
    const east = -122.49;
    const south = 37.75;
    const north = 37.77;
    const ring = [
        [west, south], [east, south], [east, north], [west, north], [west, south],
    ];
    const pointA = { longitude: west, latitude: south, name: "tp-1" };
    const pointB = { longitude: east, latitude: south, name: "tp-2" };
    const pair = { id: "thermo-1", pointA, pointB, length: 1 };
    useStorage(t, {
        version: 1,
        eliminatedPolygons: [{
            name: "tp-1-others",
            coords: ring.map(([longitude, latitude]) => ({ longitude, latitude })),
        }],
        eliminatedMultiPolygons: [
            { key: "district-1-others", type: "MultiPolygon", coordinates: [[ring]] },
            { key: "district-1-others", type: "MultiPolygon", coordinates: [[
                ring.map(([longitude, latitude]) => [longitude + 0.03, latitude]),
            ]] },
        ],
        thermometerPairs: [pair],
        showEliminatedAreas: false,
    });
    const saved = loadSavedState();
    assert.ok(saved);
    assert.equal(saved.version, 2);
    assert.equal(saved.overlayVisible, false);
    assert.deepEqual(saved.thermometerPairs, [pair]);
    assert.deepEqual(saved.clues.map((clue) => [clue.kind, clue.answer, clue.enabled]), [
        ["legacy", "exclude", true],
        ["legacy", "exclude", true],
    ]);
    const remaining = searchAreaForClues(saved.clues, PLAYABLE).area;
    assert.ok(remaining);
    assert.equal(areaContains(remaining, { longitude: -122.5, latitude: 37.76 }), false);
    assert.equal(areaContains(remaining, { longitude: -122.47, latitude: 37.76 }), false);
    assert.equal(areaContains(remaining, { longitude: -122.43, latitude: 37.76 }), true);

    saveState(saved);
    assert.deepEqual(loadSavedState(), saved);
});

test("unusable v2 clues are preserved for recovery without blocking valid clues", (t) => {
    const radar = {
        kind: "radar", id: "radar", label: "Radar", enabled: true, answer: "keep",
        center: { longitude: -122.43, latitude: 37.76 }, radiusMiles: 1,
    };
    const initial = { version: 2, clues: [null, { ...radar, center: null }, radar] };
    const stored = useStorage(t, initial);
    t.mock.method(console, "warn", () => {});

    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.clues, [radar]);
    assert.ok(searchAreaForClues(saved.clues, PLAYABLE).area);
    assert.equal(stored.get("jetlag-helper-state-recovery"), JSON.stringify(initial));
});
