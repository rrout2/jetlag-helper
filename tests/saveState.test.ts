import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
    DEFAULT_DISPLAY_PREFERENCES,
    GAME_STORAGE_KEY,
    PREFERENCES_STORAGE_KEY,
    loadDarkModeFromStorage,
    loadDisplayPreferences,
    loadSavedState,
    saveDisplayPreferences,
    saveState,
} from "../src/utils/saveState.ts";
import { areaContains, searchAreaForClues } from "../src/utils/clues.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import { TEST_PLAYABLE_AREA as PLAYABLE } from "./playableFixture.ts";

function useStorageEntries(t: TestContext, entries: Record<string, object>) {
    const stored = new Map(
        Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)])
    );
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

function useStorage(t: TestContext, initial: object) {
    return useStorageEntries(t, { [GAME_STORAGE_KEY]: initial });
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
    assert.deepEqual(saved.thermometerPairs, [pair]);
    assert.equal(loadDisplayPreferences()?.overlayVisible, false);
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
        answeredAt: "2026-01-01T00:00:00.000Z",
    };
    const initial = { version: 2, clues: [null, { ...radar, center: null }, radar] };
    const stored = useStorage(t, initial);
    t.mock.method(console, "warn", () => {});

    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.clues, [radar]);
    assert.ok(searchAreaForClues(saved.clues, PLAYABLE).area);
    assert.equal(stored.get(`${GAME_STORAGE_KEY}-recovery`), JSON.stringify(initial));
});

test("the active game keeps answer order, timestamps and enabled states across reload", (t) => {
    const stored = useStorageEntries(t, {});
    const clues = [
        {
            id: "first", label: "Radar", kind: "radar", answer: "keep", enabled: true,
            center: { longitude: -122.43, latitude: 37.76 }, radiusMiles: 1,
            answeredAt: "2026-01-01T10:00:00.000Z",
        },
        {
            id: "second", label: "Hospitals", kind: "matching", answer: "exclude", enabled: false,
            sourceKey: "landmark:6:-122.45:37.78",
            area: {
                type: "Polygon",
                coordinates: [[
                    [-122.46, 37.77], [-122.44, 37.77], [-122.44, 37.79],
                    [-122.46, 37.79], [-122.46, 37.77],
                ]],
            },
            answeredAt: "2026-01-01T10:05:00.000Z",
        },
    ];
    saveState({ clues, thermometerPairs: [] });

    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.clues, clues);
    if (saved.clues[0].kind !== "radar" || saved.clues[1].kind !== "matching") {
        assert.fail("expected the clue kinds to round-trip");
    }
    assert.equal(saved.clues[0].answeredAt, "2026-01-01T10:00:00.000Z");
    assert.equal(saved.clues[1].answeredAt, "2026-01-01T10:05:00.000Z");
    assert.deepEqual(saved.clues.map((clue) => clue.enabled), [true, false]);
    assert.ok(stored.has(GAME_STORAGE_KEY));
});

test("a matching clue keeps the category and selection needed to edit it later", (t) => {
    useStorageEntries(t, {});
    const clue = {
        id: "district",
        label: "District 9",
        kind: "matching" as const,
        answer: "exclude" as const,
        enabled: true,
        sourceKey: "district-9",
        location: {
            point: { longitude: -122.4194, latitude: 37.7749 },
            label: "Search point",
        },
        matching: {
            category: MapStatus.SUPERVISOR_DISTRICTS,
            sourceKey: "district-9",
            label: "District 9",
            anchor: { longitude: -122.4194, latitude: 37.7749 },
        },
        area: {
            type: "Polygon" as const,
            coordinates: [[
                [-122.43, 37.75], [-122.41, 37.75], [-122.41, 37.77],
                [-122.43, 37.77], [-122.43, 37.75],
            ]],
        },
        answeredAt: "2026-01-01T10:00:00.000Z",
    };
    saveState({ clues: [clue], thermometerPairs: [] });

    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.clues, [clue]);
});

test("pending questions survive a reload without becoming clues", (t) => {
    useStorageEntries(t, {});
    const pending = [
        {
            id: "p1",
            askedAt: "2026-01-01T10:00:00.000Z",
            question: {
                kind: "radar" as const,
                center: { longitude: -122.43, latitude: 37.76 },
                radiusMiles: 1,
                label: "Walked here",
            },
        },
        {
            id: "p2",
            askedAt: "2026-01-01T10:05:00.000Z",
            question: {
                kind: "radar" as const,
                center: { longitude: -122.41, latitude: 37.78 },
                radiusMiles: 0.5,
                label: "Moved on",
            },
        },
    ];

    saveState({ clues: [], thermometerPairs: [], pendingQuestions: pending });

    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.pendingQuestions, pending);
    assert.deepEqual(saved.clues, []);
    assert.equal(searchAreaForClues(saved.clues, PLAYABLE).area !== null, true);
});

test("display preferences save independently of the active game", (t) => {
    const stored = useStorageEntries(t, {});
    const radar = {
        id: "radar", label: "Radar", kind: "radar", answer: "keep", enabled: true,
        center: { longitude: -122.43, latitude: 37.76 }, radiusMiles: 1,
        answeredAt: "2026-01-01T10:00:00.000Z",
    };
    saveState({ clues: [radar], thermometerPairs: [] });
    const gameBefore = stored.get(GAME_STORAGE_KEY);

    saveDisplayPreferences({
        ...DEFAULT_DISPLAY_PREFERENCES,
        isDarkMode: true,
        mapStatus: 6,
        landmarkLayers: [6, 8],
        overlayVisible: false,
        clueBoundariesVisible: false,
        zapperMode: true,
        highlightMyPolygon: true,
        viewState: { longitude: -122.4, latitude: 37.75, zoom: 14 },
    });

    const preferences = loadDisplayPreferences();
    assert.deepEqual(preferences, {
        isDarkMode: true,
        mapStatus: 6,
        landmarkLayers: [6, 8],
        overlayVisible: false,
        clueBoundariesVisible: false,
        zapperMode: true,
        highlightMyPolygon: true,
        viewState: { longitude: -122.4, latitude: 37.75, zoom: 14 },
    });
    assert.equal(loadDarkModeFromStorage(), true);
    assert.equal(stored.get(GAME_STORAGE_KEY), gameBefore);
    assert.ok(stored.has(PREFERENCES_STORAGE_KEY));

    const game = loadSavedState();
    assert.ok(game);
    // The enabled answer still constrains the search exactly as it did before
    // the display preference change.
    assert.ok(searchAreaForClues(game.clues, PLAYABLE).area);
    assert.deepEqual(game.clues, [radar]);

    const gameRaw = JSON.parse(stored.get(GAME_STORAGE_KEY) ?? "{}");
    assert.equal("overlayVisible" in gameRaw, false);
    assert.equal("isDarkMode" in gameRaw, false);
});

test("missing display preferences fall back to defaults", (t) => {
    useStorageEntries(t, {});
    assert.equal(loadDisplayPreferences(), null);
    assert.equal(loadDarkModeFromStorage(), false);
    assert.equal(DEFAULT_DISPLAY_PREFERENCES.overlayVisible, true);
});
