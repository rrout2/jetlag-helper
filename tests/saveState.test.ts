import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
    DEFAULT_DISPLAY_PREFERENCES,
    GAME_STORAGE_KEY,
    PREFERENCES_STORAGE_KEY,
    clearDisplayPreferences,
    loadDarkModeFromStorage,
    loadDisplayPreferences,
    loadSavedState,
    saveDisplayPreferences,
    saveState,
    savedStateForGame,
} from "../src/utils/saveState.ts";
import { areaContains, searchAreaForClues, type CluePoint } from "../src/utils/clues.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import type { PendingQuestion } from "../src/utils/pendingQuestions.ts";
import {
    CURRENT_THERMOMETER_GEOMETRY_VERSION,
    LEGACY_THERMOMETER_GEOMETRY_VERSION,
} from "../src/utils/thermometerMetadata.ts";
import {
    thermometerQuestion,
    thermometerSides,
} from "../src/utils/thermometerQuestion.ts";
import { DEFAULT_MAP_STYLE } from "../src/utils/mapStyles.ts";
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
            removeItem: (name: string) => { stored.delete(name); },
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

test("a saved Aquarium of the Bay exclusion extends past the old northern edge", (t) => {
    const clue = {
        kind: "matching", id: "bay", label: "Aquarium of the Bay", enabled: true, answer: "exclude",
        sourceKey: "landmark:1:-122.4095:37.8085",
        area: { type: "Polygon", coordinates: [[
            [-122.353658, 37.81711700000001], [-122.353658, 37.71287957488974],
            [-122.43775, 37.7890025729229], [-122.46882950943262, 37.81711700000001],
            [-122.353658, 37.81711700000001],
        ]] },
    };
    useStorage(t, { version: 2, clues: [clue] });
    const saved = loadSavedState()?.clues[0];
    assert.ok(saved?.kind === "matching");
    assert.ok(areaContains(saved.area, { longitude: -122.371, latitude: 37.8185 }));
});

test("a version 1 save is not migrated", (t) => {
    useStorage(t, {
        version: 1,
        eliminatedPolygons: [{ name: "old", coords: [] }],
        showEliminatedAreas: false,
    });
    t.mock.method(console, "warn", () => {});
    assert.equal(loadSavedState(), null);
});

test("fresh saves over a legacy record are stamped current and reload", (t) => {
    const stored = useStorage(t, {
        version: 1,
        eliminatedPolygons: [{ name: "old", coords: [] }],
        showEliminatedAreas: false,
    });
    const radar = {
        kind: "radar", id: "radar", label: "Radar", enabled: true, answer: "keep",
        center: { longitude: -122.43, latitude: 37.76 }, radiusMiles: 1,
        answeredAt: "2026-01-01T00:00:00.000Z",
    };

    assert.equal(saveState({ clues: [radar] }), true);

    const raw = JSON.parse(stored.get(GAME_STORAGE_KEY) ?? "{}") as { version?: unknown };
    assert.equal(raw.version, 2);
    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.clues, [radar]);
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
    saveState({ clues });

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
    saveState({ clues: [clue] });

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

    saveState({ clues: [], pendingQuestions: pending });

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
    saveState({ clues: [radar] });
    const gameBefore = stored.get(GAME_STORAGE_KEY);

    saveDisplayPreferences({
        ...DEFAULT_DISPLAY_PREFERENCES,
        isDarkMode: true,
        landmarkLayers: [6, 8],
        overlayVisible: false,
        clueBoundariesVisible: false,
        mapStyle: "satellite",
        viewState: { longitude: -122.4, latitude: 37.75, zoom: 14 },
    });

    const preferences = loadDisplayPreferences();
    assert.deepEqual(preferences, {
        isDarkMode: true,
        landmarkLayers: [6, 8],
        overlayVisible: false,
        clueBoundariesVisible: false,
        mapStyle: "satellite",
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
    assert.equal(DEFAULT_DISPLAY_PREFERENCES.mapStyle, DEFAULT_MAP_STYLE);
});

test("the map style is saved independently of dark mode", (t) => {
    useStorageEntries(t, {});
    saveDisplayPreferences({
        ...DEFAULT_DISPLAY_PREFERENCES,
        isDarkMode: true,
        mapStyle: "outdoors",
    });
    assert.deepEqual(loadDisplayPreferences(), {
        ...DEFAULT_DISPLAY_PREFERENCES,
        isDarkMode: true,
        mapStyle: "outdoors",
    });

    // A saved style that no longer exists falls back instead of breaking the map.
    saveDisplayPreferences({
        ...DEFAULT_DISPLAY_PREFERENCES,
        mapStyle: "volcano" as never,
    });
    assert.equal(loadDisplayPreferences()?.mapStyle, DEFAULT_MAP_STYLE);
});

test("clues whose saved points are outside the globe are rejected", (t) => {
    const radar = {
        kind: "radar", id: "radar", label: "Radar", enabled: true, answer: "keep",
        center: { longitude: -122.43, latitude: 37.76 }, radiusMiles: 1,
        answeredAt: "2026-01-01T00:00:00.000Z",
    };
    const beyondLongitude = { ...radar, id: "west", center: { longitude: 220, latitude: 37.76 } };
    const beyondLatitude = { ...radar, id: "north", center: { longitude: -122.43, latitude: 91 } };
    const stored = useStorage(t, { version: 2, clues: [beyondLongitude, beyondLatitude, radar] });
    t.mock.method(console, "warn", () => {});

    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.clues.map((clue) => clue.id), ["radar"]);
    assert.ok(stored.has(`${GAME_STORAGE_KEY}-recovery`));
});

test("pending questions whose saved points are outside the globe are rejected", (t) => {
    useStorageEntries(t, {});
    const question = {
        kind: "radar" as const,
        center: { longitude: -122.4, latitude: 37.7 },
        radiusMiles: 1,
    };
    saveState({
        clues: [],
        pendingQuestions: [
            { id: "valid", askedAt: "2026-01-01T10:00:00.000Z", question },
            {
                id: "west",
                askedAt: "2026-01-01T10:01:00.000Z",
                question: { ...question, center: { longitude: -181, latitude: 37.7 } },
            },
        ],
    });
    t.mock.method(console, "warn", () => {});
    assert.deepEqual(
        loadSavedState()?.pendingQuestions?.map(({ id }) => id),
        ["valid"]
    );
});

test("answered references and retired question references survive a reload", (t) => {
    useStorageEntries(t, {});
    const clue = {
        id: "recorded",
        label: "Radar",
        kind: "radar" as const,
        answer: "keep" as const,
        enabled: true,
        center: { longitude: -122.43, latitude: 37.76 },
        radiusMiles: 1,
        answeredAt: "2026-01-01T10:00:00.000Z",
        reference: "answered-ref",
    };
    saveState({
        clues: [clue],
        pendingQuestions: [],
        retiredQuestionRefs: ["retired-ref"],
    });
    const saved = loadSavedState();
    assert.ok(saved);
    assert.equal(saved.clues[0].reference, "answered-ref");
    assert.deepEqual(saved.retiredQuestionRefs, ["retired-ref"]);
});

test("pending questions with duplicate, answered or retired references are dropped and recovered", (t) => {
    const question = {
        kind: "radar" as const,
        center: { longitude: -122.43, latitude: 37.76 },
        radiusMiles: 1,
    };
    const pending = (id: string, label: string) => ({
        id,
        askedAt: "2026-01-01T10:00:00.000Z",
        question: { ...question, label },
    });
    const answered = {
        id: "answered-clue",
        kind: "radar" as const,
        label: "Radar",
        enabled: true,
        answer: "keep" as const,
        center: { longitude: -122.43, latitude: 37.76 },
        radiusMiles: 1,
        answeredAt: "2026-01-01T10:00:00.000Z",
        reference: "answered-ref",
    };
    const initial = {
        version: 2,
        clues: [answered],
        pendingQuestions: [
            pending("kept", "first"),
            pending("kept", "duplicate"),
            pending("answered-ref", "already answered"),
            pending("retired-ref", "retired replacement"),
            pending("other", "valid"),
        ],
        retiredQuestionRefs: ["retired-ref"],
    };
    const stored = useStorage(t, initial);
    t.mock.method(console, "warn", () => {});

    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.pendingQuestions?.map(({ id }) => id), ["kept", "other"]);
    assert.equal(saved.pendingQuestions?.[0].question.label, "first");
    assert.deepEqual(saved.clues.map(({ id }) => id), ["answered-clue"]);
    assert.deepEqual(saved.retiredQuestionRefs, ["retired-ref"]);
    assert.equal(stored.get(`${GAME_STORAGE_KEY}-recovery`), JSON.stringify(initial));
});

test("a full game snapshot clears retired references omitted as empty and keeps unknown stored fields", (t) => {
    const stored = useStorage(t, {
        version: 2,
        clues: [],
        pendingQuestions: [],
        retiredQuestionRefs: ["replaced-ref"],
        draft: { kind: "radar", center: null, radius: "2" },
    });

    saveState(savedStateForGame({
        clues: [],
        pendingQuestions: [],
        retiredQuestionRefs: [],
    }));

    const saved = loadSavedState();
    assert.ok(saved);
    assert.equal(saved.retiredQuestionRefs, undefined);
    const raw = JSON.parse(stored.get(GAME_STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    assert.equal("retiredQuestionRefs" in raw, false);
    assert.deepEqual(raw.draft, { kind: "radar", center: null, radius: "2" });
});

test("a save over a newer-version record is rejected without changing its bytes", (t) => {
    const initial = {
        version: 3,
        clues: [],
        futureField: { kept: true },
    };
    const stored = useStorage(t, initial);
    const rawBefore = stored.get(GAME_STORAGE_KEY);
    t.mock.method(console, "error", () => {});

    assert.equal(saveState({ clues: [] }), false);

    assert.equal(stored.get(GAME_STORAGE_KEY), rawBefore);
    assert.deepEqual(JSON.parse(stored.get(GAME_STORAGE_KEY) ?? "{}"), initial);
});

test("malformed and unsupported saved records are preserved for recovery", (t) => {
    const stored = useStorageEntries(t, {});
    t.mock.method(console, "warn", () => {});
    t.mock.method(console, "error", () => {});
    const cases = [
        "{broken",
        JSON.stringify({ version: 2, pendingQuestions: [] }),
        JSON.stringify({ version: 3, clues: [] }),
    ];
    for (const raw of cases) {
        stored.set(GAME_STORAGE_KEY, raw);
        assert.equal(loadSavedState(), null);
        assert.equal(stored.get(`${GAME_STORAGE_KEY}-recovery`), raw);
    }
});

test("legacy display preferences beside the game are cleared without rewriting gameplay", (t) => {
    const radar = {
        kind: "radar", id: "radar", label: "Radar", enabled: true, answer: "keep",
        center: { longitude: -122.43, latitude: 37.76 }, radiusMiles: 1,
        answeredAt: "2026-01-01T00:00:00.000Z",
    };
    const stored = useStorage(t, {
        version: 2,
        clues: [radar],
        pendingQuestions: [],
        isDarkMode: true,
        mapStyle: "satellite",
    });
    assert.equal(loadDisplayPreferences()?.isDarkMode, true);
    assert.equal(loadDisplayPreferences()?.mapStyle, "satellite");

    clearDisplayPreferences();

    assert.equal(loadDisplayPreferences(), null);
    assert.equal(loadDarkModeFromStorage(), false);
    const raw = JSON.parse(stored.get(GAME_STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    assert.equal("isDarkMode" in raw, false);
    assert.equal("mapStyle" in raw, false);
    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.clues, [radar]);
});

test("saveState reports storage failure instead of pretending it wrote", (t) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
            getItem: () => null,
            setItem: () => {
                throw new Error("QuotaExceededError");
            },
        },
    });
    t.after(() => {
        if (original) Object.defineProperty(globalThis, "localStorage", original);
        else Reflect.deleteProperty(globalThis, "localStorage");
    });
    t.mock.method(console, "error", () => {});

    assert.equal(saveState({ clues: [] }), false);
});

test("a saved view outside the globe falls back instead of breaking the map", (t) => {
    useStorageEntries(t, {
        [PREFERENCES_STORAGE_KEY]: {
            isDarkMode: false,
            viewState: { longitude: 999, latitude: 37.7, zoom: 12 },
        },
    });
    assert.deepEqual(
        loadDisplayPreferences()?.viewState,
        DEFAULT_DISPLAY_PREFERENCES.viewState
    );

    useStorageEntries(t, {
        [PREFERENCES_STORAGE_KEY]: {
            isDarkMode: false,
            viewState: { longitude: -122.4, latitude: -95, zoom: 12 },
        },
    });
    assert.deepEqual(
        loadDisplayPreferences()?.viewState,
        DEFAULT_DISPLAY_PREFERENCES.viewState
    );
});

const THERMOMETER_START: CluePoint = { longitude: -122.49, latitude: 37.72 };
const THERMOMETER_FINISH: CluePoint = { longitude: -122.37, latitude: 37.81 };
const BETWEEN_DIVIDERS: CluePoint = {
    longitude: -122.4720380931098,
    latitude: 37.8,
};

function legacyThermometerSides() {
    const sides = thermometerSides(
        THERMOMETER_START,
        THERMOMETER_FINISH,
        LEGACY_THERMOMETER_GEOMETRY_VERSION
    );
    assert.ok(sides);
    return sides;
}

test("a legacy thermometer clue keeps its original divider and geometry on reload", (t) => {
    useStorageEntries(t, {});
    const sides = legacyThermometerSides();
    const clue = {
        id: "legacy-thermo",
        kind: "thermometer" as const,
        label: "Thermometer · 1 mi",
        answer: "keep" as const,
        enabled: true,
        answeredAt: "2026-01-01T10:00:00.000Z",
        area: sides.finish,
        location: { point: { ...THERMOMETER_FINISH }, label: "Finish" },
        thermometer: {
            start: { ...THERMOMETER_START },
            finish: { ...THERMOMETER_FINISH },
            target: 1,
        },
    };
    saveState({ clues: [clue] });

    const saved = loadSavedState();
    assert.ok(saved);
    assert.deepEqual(saved.clues, [clue]);
    const remaining = searchAreaForClues(saved.clues, PLAYABLE).area;
    assert.ok(remaining);
    assert.equal(areaContains(remaining, BETWEEN_DIVIDERS), false);
    assert.equal(areaContains(sides.finish, BETWEEN_DIVIDERS), false);
    assert.equal(areaContains(remaining, { longitude: -122.36, latitude: 37.8 }), true);

    // Recomputing alongside another clue still uses the stored legacy divider.
    const wideRadar = {
        id: "wide-radar",
        kind: "radar" as const,
        label: "Radar",
        answer: "keep" as const,
        enabled: true,
        center: { longitude: -122.43, latitude: 37.76 },
        radiusMiles: 100,
    };
    const combined = searchAreaForClues([...saved.clues, wideRadar], PLAYABLE).area;
    assert.ok(combined);
    assert.equal(areaContains(combined, BETWEEN_DIVIDERS), false);
    assert.equal(areaContains(combined, { longitude: -122.36, latitude: 37.8 }), true);
});

test("a legacy awaiting Thermometer question reloads with geographic geometry", (t) => {
    useStorageEntries(t, {});
    const sides = legacyThermometerSides();
    const pending: PendingQuestion = {
        id: "legacy-pending",
        askedAt: "2026-01-01T10:00:00.000Z",
        question: {
            kind: "thermometer",
            area: sides.finish,
            label: "Thermometer · 1 mi",
            location: { point: { ...THERMOMETER_FINISH }, label: "Finish" },
            thermometer: {
                start: { ...THERMOMETER_START },
                finish: { ...THERMOMETER_FINISH },
                target: 1,
            },
        },
    };
    saveState({ clues: [], pendingQuestions: [pending] });

    const saved = loadSavedState();
    assert.ok(saved);
    const [loaded] = saved.pendingQuestions ?? [];
    assert.ok(loaded?.question.kind === "thermometer");
    const expected = thermometerQuestion(THERMOMETER_START, THERMOMETER_FINISH, 1);
    assert.ok(expected?.kind === "thermometer");
    assert.deepEqual(loaded.question.area, expected.area);
    assert.equal(
        loaded.question.thermometer?.geometryVersion,
        CURRENT_THERMOMETER_GEOMETRY_VERSION
    );
    assert.equal(areaContains(loaded.question.area, BETWEEN_DIVIDERS), true);
});

test("a split Thermometer area survives a pending question round trip", (t) => {
    useStorageEntries(t, {});
    const question = thermometerQuestion(
        { longitude: -122.50648049294978, latitude: 37.834989569866586 },
        { longitude: -122.50648049999998, latitude: 37.834997 },
        1
    );
    assert.ok(question?.kind === "thermometer");
    assert.equal(question.area.type, "MultiPolygon");
    const pending = { id: "split-area", askedAt: "2026-01-01T10:00:00.000Z", question };
    assert.equal(saveState({ clues: [], pendingQuestions: [pending] }), true);
    assert.deepEqual(loadSavedState()?.pendingQuestions?.[0]?.question.area, question.area);
});
