import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
    GAME_STORAGE_KEY,
    PREFERENCES_STORAGE_KEY,
    loadSavedState,
    saveState,
} from "../src/utils/saveState.ts";
import {
    ARCHIVES_STORAGE_KEY,
    archiveGame,
    clearLocalData,
    deleteArchive,
    formatArchiveDate,
    archiveClueSummaries,
    formatArchiveRemaining,
    isZeroAreaArchive,
    loadArchives,
    restoreGameSnapshot,
    saveArchives,
} from "../src/utils/gameArchives.ts";
import { DRAFT_STORAGE_KEY } from "../src/utils/questionDraft.ts";
import {
    HIDER_LOCATION_STORAGE_KEY,
    loadHiderLocation,
    saveHiderLocation,
} from "../src/utils/hiderLocation.ts";
import {
    ACTIVE_WALK_STORAGE_KEY,
    loadActiveWalk,
    saveActiveWalk,
} from "../src/utils/liveWalk.ts";
import { areaContains, searchAreaForClues, type Clue, type CluePoint } from "../src/utils/clues.ts";
import { LEGACY_THERMOMETER_GEOMETRY_VERSION } from "../src/utils/thermometerMetadata.ts";
import { thermometerSides } from "../src/utils/thermometerQuestion.ts";
import { TEST_PLAYABLE_AREA } from "./playableFixture.ts";

const RADAR: Clue = {
    id: "clue-1",
    kind: "radar",
    label: "Radar",
    center: { longitude: -122.43, latitude: 37.76 },
    radiusMiles: 1,
    answer: "keep",
    enabled: true,
    answeredAt: "2026-01-01T10:00:00.000Z",
};

function useStorage(t: TestContext, entries: Record<string, object> = {}) {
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

test("archiving keeps the full game record, including fields from later tickets", (t) => {
    useStorage(t, {
        [GAME_STORAGE_KEY]: {
            version: 2,
            clues: [{ ...RADAR, answeredAt: "2026-01-01T09:00:00.000Z" }],
            draft: { center: { longitude: -122.4, latitude: 37.7 }, radiusMiles: 2 },
        },
    });

    const archive = archiveGame(
        {
            clues: [RADAR],
            draft: { center: { longitude: -122.4, latitude: 37.7 }, radiusMiles: 2 },
        },
        0.25,
        new Date("2026-01-02T11:30:00.000Z")
    );
    assert.ok(archive);
    assert.equal(archive.clueCount, 1);
    assert.equal(archive.remainingFraction, 0.25);
    assert.equal(archive.archivedAt, "2026-01-02T11:30:00.000Z");
    // The game date comes from the first answer, not from the archive time,
    // and the live clue wins over the older debounced copy.
    assert.equal(archive.startedAt, "2026-01-01T10:00:00.000Z");
    const stored = archive.game as { version?: number; draft?: unknown };
    assert.equal(stored.version, 2);
    assert.deepEqual(stored.draft, {
        center: { longitude: -122.4, latitude: 37.7 },
        radiusMiles: 2,
    });

    saveArchives([archive]);
    const loaded = loadArchives();
    assert.equal(loaded.length, 1);
    assert.deepEqual(loaded[0].game, archive.game);
});

test("a game with no clues or other work is not archived", (t) => {
    useStorage(t);
    assert.equal(archiveGame({ clues: [] }, 1), null);
});

test("pending questions and drafts are enough to archive a game", (t) => {
    useStorage(t, {
        [DRAFT_STORAGE_KEY]: { kind: "radar", center: null, radius: "1" },
    });
    const pendingOnly = archiveGame({
        clues: [],
        pendingQuestions: [{
            id: "p1",
            askedAt: "2026-01-01T10:00:00.000Z",
            question: {
                kind: "radar",
                center: { longitude: -122.43, latitude: 37.76 },
                radiusMiles: 1,
            },
        }],
    }, 1);
    assert.ok(pendingOnly);
    assert.equal(pendingOnly.clueCount, 0);

    const draftOnly = archiveGame({ clues: [] }, 1);
    assert.ok(draftOnly);
    assert.deepEqual(draftOnly.draft, { kind: "radar", center: null, radius: "1" });
});

test("an empty area is archived and displayed as zero rather than unknown", (t) => {
    useStorage(t, {
        [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] },
    });
    const archive = archiveGame({ clues: [RADAR] }, 0);
    assert.ok(archive);
    assert.equal(archive.remainingFraction, 0);
    assert.equal(isZeroAreaArchive(archive.remainingFraction), true);
    // A zero-area game is a conflict, so the archive says so beside the share.
    assert.equal(
        formatArchiveRemaining(archive.remainingFraction),
        "0.0% left · no possible area"
    );
    assert.equal(formatArchiveRemaining(null), "remaining area unknown");
    assert.equal(isZeroAreaArchive(null), false);
    assert.equal(isZeroAreaArchive(0.5), false);
});

test("restoring writes the archived record back as the active game", (t) => {
    useStorage(t);
    const archive = archiveGame({ clues: [RADAR] }, 0.5);
    assert.ok(archive);
    assert.equal(restoreGameSnapshot(archive), true);
    const restored = loadSavedState();
    assert.ok(restored);
    assert.equal(restored.clues.length, 1);
    assert.equal(restored.clues[0].id, "clue-1");
});

test("an archive built over a legacy-tagged record restores with the current version", (t) => {
    useStorage(t, {
        [GAME_STORAGE_KEY]: {
            version: 1,
            eliminatedPolygons: [{ name: "old", coords: [] }],
        },
    });

    const archive = archiveGame({ clues: [RADAR] }, 0.5);
    assert.ok(archive);
    assert.equal(archive.game.version, 2);
    assert.equal(restoreGameSnapshot(archive), true);

    const restored = loadSavedState();
    assert.ok(restored);
    assert.deepEqual(restored.clues, [RADAR]);
});

test("restoring refuses to overwrite a newer-version active game", (t) => {
    const stored = useStorage(t);
    const archive = archiveGame({ clues: [RADAR] }, 0.5);
    assert.ok(archive);
    const futureRaw = JSON.stringify({
        version: 3,
        clues: [],
        futureField: { kept: true },
    });
    stored.set(GAME_STORAGE_KEY, futureRaw);
    const activeDraft = { kind: "radar", center: null, radius: "1" };
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(activeDraft));
    t.mock.method(console, "error", () => {});

    assert.equal(restoreGameSnapshot(archive), false);

    assert.equal(stored.get(GAME_STORAGE_KEY), futureRaw);
    assert.equal(stored.get(DRAFT_STORAGE_KEY), JSON.stringify(activeDraft));
});

test("restoring refuses to write an archive tagged for a newer version", (t) => {
    const stored = useStorage(t, {
        [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] },
    });
    const rawBefore = stored.get(GAME_STORAGE_KEY);
    const archive = archiveGame({ clues: [RADAR] }, 0.5);
    assert.ok(archive);
    archive.game.version = 3;
    t.mock.method(console, "error", () => {});

    assert.equal(restoreGameSnapshot(archive), false);
    assert.equal(stored.get(GAME_STORAGE_KEY), rawBefore);
});

test("archiving and restoring drop legacy display preferences from game records", (t) => {
    const stored = useStorage(t, {
        [GAME_STORAGE_KEY]: {
            version: 2,
            clues: [RADAR],
            pendingQuestions: [],
            isDarkMode: true,
            mapStyle: "satellite",
        },
    });

    const archive = archiveGame({ clues: [RADAR] }, 0.5);
    assert.ok(archive);
    assert.equal("isDarkMode" in archive.game, false);
    assert.equal("mapStyle" in archive.game, false);

    archive.game.isDarkMode = true;
    archive.game.mapStyle = "satellite";
    assert.equal(restoreGameSnapshot(archive), true);
    const raw = JSON.parse(stored.get(GAME_STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    assert.equal("isDarkMode" in raw, false);
    assert.equal("mapStyle" in raw, false);
    assert.deepEqual(raw.clues, [RADAR]);
});

test("restoring preserves a malformed active record for recovery", (t) => {
    const stored = useStorage(t);
    const archive = archiveGame({ clues: [RADAR] }, 0.5);
    assert.ok(archive);
    stored.set(GAME_STORAGE_KEY, "{broken");
    t.mock.method(console, "warn", () => {});
    t.mock.method(console, "error", () => {});

    assert.equal(restoreGameSnapshot(archive), true);
    assert.equal(stored.get(`${GAME_STORAGE_KEY}-recovery`), "{broken");
    assert.equal(loadSavedState()?.clues[0].id, "clue-1");
});

test("archives are listed newest first, deleted one at a time, and invalid entries ignored", (t) => {
    useStorage(t);
    const older = archiveGame(
        { clues: [{ ...RADAR, id: "old" }] },
        0.4,
        new Date("2026-01-01T08:00:00.000Z")
    );
    const newer = archiveGame(
        { clues: [{ ...RADAR, id: "new" }] },
        0.2,
        new Date("2026-01-02T08:00:00.000Z")
    );
    assert.ok(older && newer);
    saveArchives([older, newer]);
    const raw = JSON.parse(localStorage.getItem(ARCHIVES_STORAGE_KEY) as string);
    raw.push({ id: "broken" });
    localStorage.setItem(ARCHIVES_STORAGE_KEY, JSON.stringify(raw));

    assert.deepEqual(loadArchives().map(({ id }) => id), [newer.id, older.id]);
    const remaining = deleteArchive(loadArchives(), newer.id);
    assert.deepEqual(remaining.map(({ id }) => id), [older.id]);
    saveArchives(remaining);
    assert.deepEqual(loadArchives().map(({ id }) => id), [older.id]);
});

test("clearing local data removes games, archives and preferences", (t) => {
    const stored = useStorage(t, {
        [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] },
        [PREFERENCES_STORAGE_KEY]: { isDarkMode: true },
        [`${GAME_STORAGE_KEY}-recovery`]: { version: 2 },
        [ARCHIVES_STORAGE_KEY]: [],
        [ACTIVE_WALK_STORAGE_KEY]: {
            start: { longitude: -122.4, latitude: 37.7 },
            target: "1",
            finish: null,
            finishSource: "live",
            finishConfirmed: false,
        },
    });
    clearLocalData();
    assert.deepEqual([...stored.keys()], []);
});

test("an active live walk travels with the archive and comes back on restore", (t) => {
    const walk = {
        start: { longitude: -122.4, latitude: 37.7 },
        target: "1",
        finish: { longitude: -122.39, latitude: 37.7 },
        finishSource: "live" as const,
        finishConfirmed: true,
    };
    useStorage(t, {
        [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] },
        [ACTIVE_WALK_STORAGE_KEY]: walk,
    });
    const archive = archiveGame({ clues: [RADAR] }, 0.3);
    assert.ok(archive);
    assert.deepEqual(archive.activeWalk, walk);

    saveArchives([archive]);
    localStorage.removeItem(ACTIVE_WALK_STORAGE_KEY);
    const [loaded] = loadArchives();
    assert.equal(restoreGameSnapshot(loaded), true);
    assert.deepEqual(loadActiveWalk(), walk);
});

test("restoring a game without a walk clears the current walk", (t) => {
    useStorage(t, { [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] } });
    const archive = archiveGame({ clues: [RADAR] }, 0.3);
    assert.ok(archive);
    assert.equal(archive.activeWalk, null);

    saveActiveWalk({
        start: { longitude: -122.4, latitude: 37.7 },
        target: "1",
        finish: null,
        finishSource: "live",
        finishConfirmed: false,
    });
    assert.equal(restoreGameSnapshot(archive), true);
    assert.equal(loadActiveWalk(), null);
});

test("an unfinished question draft travels with the archive and comes back on restore", (t) => {
    const draft = { kind: "radar", center: { longitude: -122.4, latitude: 37.7 }, radius: "2" };
    useStorage(t, {
        [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] },
        [DRAFT_STORAGE_KEY]: draft,
    });
    const archive = archiveGame({ clues: [RADAR] }, 0.3);
    assert.ok(archive);
    assert.deepEqual(archive.draft, draft);

    saveArchives([archive]);
    // The displaced game has no draft, so restoring must clear the active slot.
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    const [loaded] = loadArchives();
    assert.equal(restoreGameSnapshot(loaded), true);
    assert.deepEqual(JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) as string), draft);
});

test("clearing local data removes an unfinished draft and the Ask hint", (t) => {
    const stored = useStorage(t, {
        [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] },
        [DRAFT_STORAGE_KEY]: { kind: "radar", center: null, radius: "1" },
    });
    localStorage.setItem("jetlag-helper-ask-hint-dismissed", "1");
    clearLocalData();
    assert.deepEqual([...stored.keys()], []);
});

test("clearing local data removes the private Hider location", (t) => {
    const stored = useStorage(t, {
        [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] },
    });
    saveHiderLocation({ longitude: -122.4194, latitude: 37.7749 });

    clearLocalData();

    assert.equal(loadHiderLocation(), null);
    assert.equal(stored.has(HIDER_LOCATION_STORAGE_KEY), false);
});

test("archive dates are shown absolutely", () => {
    assert.equal(formatArchiveDate("2026-01-02T09:05:00"), "2026-01-02 09:05");
});

test("remaining percentages keep a stable wording at each threshold", () => {
    assert.equal(formatArchiveRemaining(1), "100% left");
    assert.equal(formatArchiveRemaining(0.9996), ">99% left");
    assert.equal(formatArchiveRemaining(0.5), "50% left");
    assert.equal(formatArchiveRemaining(0.095), "9.5% left");
    assert.equal(formatArchiveRemaining(0.0005), "<0.1% left");
    assert.equal(isZeroAreaArchive(0.0005), false);
});

test("archived clues are summarized with the shared hider wording", (t) => {
    useStorage(t, { [GAME_STORAGE_KEY]: { version: 2, clues: [RADAR] } });
    const matching = {
        id: "match-1",
        kind: "matching" as const,
        label: "Hospitals",
        answer: "exclude" as const,
        enabled: true,
        sourceKey: "landmark:6:-122.45:37.78",
        area: {
            type: "Polygon" as const,
            coordinates: [[
                [-122.46, 37.77], [-122.44, 37.77], [-122.44, 37.79],
                [-122.46, 37.79], [-122.46, 37.77],
            ]],
        },
        answeredAt: "2026-01-01T11:00:00.000Z",
    };
    const archive = archiveGame({ clues: [RADAR, matching] }, 0.4);
    assert.ok(archive);
    assert.deepEqual(archiveClueSummaries(archive), [
        { id: "clue-1", label: "Radar", answer: "Yes, inside" },
        { id: "match-1", label: "Hospitals", answer: "No, different" },
    ]);
});

test("a legacy thermometer clue restores from an archive with its original divider", (t) => {
    const start: CluePoint = { longitude: -122.49, latitude: 37.72 };
    const finish: CluePoint = { longitude: -122.37, latitude: 37.81 };
    const between: CluePoint = {
        longitude: -122.4720380931098,
        latitude: 37.8,
    };
    const sides = thermometerSides(
        start,
        finish,
        LEGACY_THERMOMETER_GEOMETRY_VERSION
    );
    assert.ok(sides);
    const legacy: Clue = {
        id: "legacy-thermo",
        kind: "thermometer",
        label: "Thermometer · 1 mi",
        answer: "keep",
        enabled: true,
        answeredAt: "2026-01-01T10:00:00.000Z",
        area: sides.finish,
        location: { point: { ...finish }, label: "Finish" },
        thermometer: {
            start: { ...start },
            finish: { ...finish },
            target: 1,
        },
    };
    useStorage(t, { [GAME_STORAGE_KEY]: { version: 2, clues: [legacy] } });

    const archive = archiveGame({ clues: [legacy] }, 0.5);
    assert.ok(archive);
    assert.deepEqual(archive.game.clues, [legacy]);
    saveArchives([archive]);
    const [stored] = loadArchives();
    assert.ok(stored);
    assert.equal(restoreGameSnapshot(stored), true);

    const restored = loadSavedState();
    assert.ok(restored);
    assert.deepEqual(restored.clues, [legacy]);
    const result = searchAreaForClues(restored.clues, TEST_PLAYABLE_AREA).area;
    assert.ok(result);
    assert.equal(areaContains(result, between), false);
});
