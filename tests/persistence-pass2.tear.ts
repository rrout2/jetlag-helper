import { choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";

import {
    CURRENT_SAVE_VERSION,
    GAME_STORAGE_KEY,
    clearDisplayPreferences,
    clearSavedGameRecord,
    loadDisplayPreferences,
    loadSavedState,
    saveDisplayPreferences,
    saveState,
    type DisplayPreferences,
} from "../src/utils/saveState";
import {
    createDelayedSaver,
    type DelayedSaver,
} from "../src/utils/localPersistence";
import type { Clue } from "../src/utils/clues";

const RECOVERY_KEY = `${GAME_STORAGE_KEY}-recovery`;

function radar(id: string): Clue {
    return {
        id,
        kind: "radar",
        label: "Radar " + id,
        enabled: true,
        answer: "keep",
        center: { longitude: -122.43, latitude: 37.76 },
        radiusMiles: 1,
        answeredAt: "2026-01-01T10:00:00.000Z",
    };
}

type SnapshotName = "empty" | "a" | "b";
type Snapshot = { clues: Clue[]; pendingQuestions: [] };

const SNAPSHOTS: Record<SnapshotName, Snapshot> = {
    empty: { clues: [], pendingQuestions: [] },
    a: { clues: [radar("a")], pendingQuestions: [] },
    b: { clues: [radar("b")], pendingQuestions: [] },
};
const SNAPSHOT_NAMES: SnapshotName[] = ["empty", "a", "b"];

function prefs(dark: boolean): DisplayPreferences {
    return {
        isDarkMode: dark,
        landmarkLayers: [],
        overlayVisible: true,
        clueBoundariesVisible: true,
        mapStyle: "streets",
        viewState: { longitude: -122.43, latitude: 37.76, zoom: 12 },
    };
}

const SEED_RAWS = {
    future: JSON.stringify({
        version: 3,
        clues: [],
        pendingQuestions: [],
        futureField: { kept: true },
    }),
    invalidRetired: JSON.stringify({
        version: 2,
        clues: [radar("a")],
        pendingQuestions: [],
        retiredQuestionRefs: ["not a valid reference"],
    }),
    malformed: "{broken",
    missingClues: JSON.stringify({ version: 2, pendingQuestions: [] }),
    legacyPrefs: JSON.stringify({
        version: 2,
        clues: [],
        pendingQuestions: [],
        isDarkMode: true,
    }),
} as const;

type SeedKind = keyof typeof SEED_RAWS;

type StorageLike = {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
};

type PersistenceApp = {
    entries: Map<string, string>;
    storage: StorageLike;
};

function makeStorage(entries: Map<string, string>): StorageLike {
    return {
        getItem: (key) => entries.get(key) ?? null,
        setItem: (key, value) => {
            entries.set(key, String(value));
        },
        removeItem: (key) => {
            entries.delete(key);
        },
    };
}

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

function withStorage<T>(app: PersistenceApp, fn: () => T): T {
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: app.storage,
    });
    try {
        return fn();
    } finally {
        if (originalLocalStorage) {
            Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
        } else {
            Reflect.deleteProperty(globalThis, "localStorage");
        }
    }
}

function quietly<T>(fn: () => T): T {
    const warn = console.warn;
    const error = console.error;
    console.warn = () => {};
    console.error = () => {};
    try {
        return fn();
    } finally {
        console.warn = warn;
        console.error = error;
    }
}

type Action =
    | { op: "save"; which: SnapshotName }
    | { op: "clearGame" }
    | { op: "savePrefs"; dark: boolean }
    | { op: "clearPrefs" }
    | { op: "seed"; kind: SeedKind };

type Snap = {
    loadedClues: string[] | null;
    loadedPendingCount: number | null;
    recovery: string | null;
    rawGame: string | null;
    dark: boolean | null;
};

type PersistenceReply = { saved: boolean } | null;

const persistence = host<PersistenceApp, Action, PersistenceReply, Snap>({
    open: () => {
        const entries = new Map<string, string>();
        return { entries, storage: makeStorage(entries) };
    },
    act(app, action) {
        return withStorage(app, () => quietly(() => {
            if (action.op === "save") {
                return { saved: saveState(SNAPSHOTS[action.which]) };
            }
            if (action.op === "clearGame") {
                clearSavedGameRecord();
            } else if (action.op === "savePrefs") {
                saveDisplayPreferences(prefs(action.dark));
            } else if (action.op === "clearPrefs") {
                clearDisplayPreferences();
            } else {
                app.entries.set(GAME_STORAGE_KEY, SEED_RAWS[action.kind]);
            }
            return null;
        }));
    },
    observe(app) {
        return withStorage(app, () => {
            const said = quietly(() => loadSavedState());
            const loadedPreferences = quietly(() => loadDisplayPreferences());
            return {
                loadedClues: said ? said.clues.map(({ id }) => id) : null,
                loadedPendingCount: said?.pendingQuestions?.length ?? null,
                recovery: app.entries.get(RECOVERY_KEY) ?? null,
                rawGame: app.entries.get(GAME_STORAGE_KEY) ?? null,
                dark: loadedPreferences?.isDarkMode ?? null,
            };
        });
    },
});

function isFutureRawRecord(raw: string | null): boolean {
    if (raw === null) return false;
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "number" &&
        Number.isInteger(parsed.version) &&
        parsed.version > CURRENT_SAVE_VERSION;
}

// A full save that reports success must be readable by this same build. A
// write over a newer-version record must report failure and preserve it.
type SaveState = {
    savedThisStep: SnapshotName | null;
    saveSucceeded: boolean | null;
    rejectedFuture: boolean;
    rawBeforeStep: string | null;
};

export default test<Action, SaveState, { persistence: typeof persistence }>({
    id: "persistence-save-roundtrip-pass2",
    maxSteps: 6,
    hosts: { persistence },
    state: () => ({
        savedThisStep: null,
        saveSucceeded: null,
        rejectedFuture: false,
        rawBeforeStep: null,
    }),
    choices(w): Choice<Action>[] {
        const actions: Choice<Action>[] = [
            ...SNAPSHOT_NAMES.map((which) => choice<Action>({ op: "save", which })),
            choice<Action>({ op: "clearGame" }),
        ];
        if (w.snapshots.persistence.rawGame === null) {
            actions.push(choice<Action>({ op: "seed", kind: "future" }));
        }
        return actions;
    },
    act(w, action) {
        w.state.savedThisStep = action.op === "save" ? action.which : null;
        w.state.saveSucceeded = null;
        w.state.rejectedFuture = action.op === "save" &&
            isFutureRawRecord(w.snapshots.persistence.rawGame);
        w.state.rawBeforeStep = w.snapshots.persistence.rawGame;
        w.hosts.persistence.send(action);
    },
    reply(w, sent, reply) {
        if (sent.action.op === "save") {
            w.state.saveSucceeded = reply?.saved ?? null;
        }
    },
    check(w) {
        if (w.state.savedThisStep === null) return;
        const snapshot = w.snapshots.persistence;
        if (w.state.rejectedFuture) {
            expect(w.state.saveSucceeded, "future-write-reports-failure").toEqual(false);
            expect(snapshot.rawGame, "future-record-preserved").toEqual(w.state.rawBeforeStep);
            expect(snapshot.recovery, "future-record-keeps-recovery").toEqual(w.state.rawBeforeStep);
            expect(snapshot.loadedClues, "future-record-not-loaded-as-current").toEqual(null);
            return;
        }
        expect(w.state.saveSucceeded, "save-reports-success").toEqual(true);
        expect(
            snapshot.loadedClues,
            "saved-game-reloads-in-this-build"
        ).toEqual(SNAPSHOTS[w.state.savedThisStep].clues.map(({ id }) => id));
    },
});

// Any record that loading rejects or filters must leave its original bytes in
// the recovery slot, not silently drop them.
type RecoveryState = {
    seededThisStep: SeedKind | null;
};

export const recoveryModel = test<Action, RecoveryState, { persistence: typeof persistence }>({
    id: "persistence-recovery-pass2",
    maxSteps: 2,
    hosts: { persistence },
    state: () => ({ seededThisStep: null }),
    choices(): Choice<Action>[] {
        return (["invalidRetired", "malformed", "missingClues", "future"] as const).map(
            (kind) => choice<Action>({ op: "seed", kind })
        );
    },
    act(w, action) {
        w.state.seededThisStep = action.op === "seed" ? action.kind : null;
        w.hosts.persistence.send(action);
    },
    check(w) {
        const kind = w.state.seededThisStep;
        if (kind === null) return;
        expect(
            w.snapshots.persistence.recovery,
            "rejected-record-preserves-recovery"
        ).toEqual(SEED_RAWS[kind]);
    },
});

// Clearing preferences must clear the effective preferences, including a
// legacy copy left beside the active game.
type PrefsState = {
    savedThisStep: boolean | null;
    clearedThisStep: boolean;
};

export const prefsModel = test<Action, PrefsState, { persistence: typeof persistence }>({
    id: "persistence-prefs-pass2",
    maxSteps: 6,
    hosts: { persistence },
    state: () => ({ savedThisStep: null, clearedThisStep: false }),
    choices(w): Choice<Action>[] {
        const actions: Choice<Action>[] = [
            choice<Action>({ op: "savePrefs", dark: true }),
            choice<Action>({ op: "savePrefs", dark: false }),
            choice<Action>({ op: "clearPrefs" }),
        ];
        if (w.snapshots.persistence.rawGame === null) {
            actions.push(choice<Action>({ op: "seed", kind: "legacyPrefs" }));
        }
        return actions;
    },
    act(w, action) {
        w.state.savedThisStep = action.op === "savePrefs" ? action.dark : null;
        w.state.clearedThisStep = action.op === "clearPrefs";
        w.hosts.persistence.send(action);
    },
    check(w) {
        const snapshot = w.snapshots.persistence;
        if (w.state.savedThisStep !== null) {
            expect(snapshot.dark, "saved-prefs-reload").toEqual(
                w.state.savedThisStep
            );
        }
        if (w.state.clearedThisStep) {
            expect(snapshot.dark, "cleared-prefs-load-null").toEqual(null);
            if (snapshot.rawGame !== null) {
                const raw = JSON.parse(snapshot.rawGame) as Record<string, unknown>;
                expect(
                    "isDarkMode" in raw,
                    "cleared-prefs-removes-legacy-copy"
                ).toEqual(false);
            }
        }
    },
});

// ---------------------------------------------------------------------------
// Debounced writer: schedule / tick / commit / flush must never leave an older
// snapshot in storage after a newer one should have been written.
// ---------------------------------------------------------------------------

type SaverAction =
    | { op: "schedule"; which: SnapshotName }
    | { op: "tick" }
    | { op: "commit"; which: SnapshotName }
    | { op: "flush" };

type SaverReply = { fired?: boolean; committed?: boolean };

type SaverApp = {
    entries: Map<string, string>;
    storage: StorageLike;
    saver: DelayedSaver<Snapshot>;
    timers: Map<number, () => void>;
    nextTimer: number;
};

function withFakeTimers<T>(app: SaverApp, fn: () => T): T {
    const realSetTimeout = globalThis.setTimeout;
    const realClearTimeout = globalThis.clearTimeout;
    globalThis.setTimeout = ((callback: () => void) => {
        const id = app.nextTimer++;
        app.timers.set(id, callback);
        return id as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((id: unknown) => {
        app.timers.delete(id as number);
    }) as typeof clearTimeout;
    try {
        return fn();
    } finally {
        globalThis.setTimeout = realSetTimeout;
        globalThis.clearTimeout = realClearTimeout;
    }
}

const saver = host<SaverApp, SaverAction, SaverReply | null, Snap>({
    open: () => {
        const entries = new Map<string, string>();
        const app: SaverApp = {
            entries,
            storage: makeStorage(entries),
            saver: null as unknown as DelayedSaver<Snapshot>,
            timers: new Map(),
            nextTimer: 1,
        };
        withStorage(app, () => {
            app.saver = createDelayedSaver<Snapshot>((value) => {
                return quietly(() => saveState(value));
            });
        });
        return app;
    },
    act(app, action) {
        return withStorage(app, () =>
            withFakeTimers(app, () => {
                if (action.op === "schedule") {
                    app.saver.schedule(SNAPSHOTS[action.which]);
                    return null;
                }
                if (action.op === "commit") {
                    return { committed: app.saver.commit(SNAPSHOTS[action.which]) };
                }
                if (action.op === "flush") {
                    app.saver.flush();
                    return null;
                }
                const pending = [...app.timers.entries()];
                app.timers.clear();
                for (const [, callback] of pending) callback();
                return { fired: pending.length > 0 };
            })
        );
    },
    observe(app) {
        return withStorage(app, () => {
            const said = quietly(() => loadSavedState());
            return {
                loadedClues: said ? said.clues.map(({ id }) => id) : null,
                loadedPendingCount: said?.pendingQuestions?.length ?? null,
                recovery: app.entries.get(RECOVERY_KEY) ?? null,
                rawGame: app.entries.get(GAME_STORAGE_KEY) ?? null,
                dark: null,
            };
        });
    },
});

type SaverState = {
    latest: SnapshotName | null;
    wroteThisStep: boolean;
};

export const saverModel = test<SaverAction, SaverState, { saver: typeof saver }>({
    id: "persistence-saver-pass2",
    maxSteps: 8,
    hosts: { saver },
    state: () => ({ latest: null, wroteThisStep: false }),
    choices(): Choice<SaverAction>[] {
        return [
            ...SNAPSHOT_NAMES.map((which) =>
                choice<SaverAction>({ op: "schedule", which })
            ),
            ...SNAPSHOT_NAMES.map((which) =>
                choice<SaverAction>({ op: "commit", which })
            ),
            choice<SaverAction>({ op: "tick" }),
            choice<SaverAction>({ op: "flush" }),
        ];
    },
    act(w, action) {
        w.state.wroteThisStep = action.op === "tick" || action.op === "flush";
        if (action.op === "schedule") w.state.latest = action.which;
        w.hosts.saver.send(action);
    },
    reply(w, sent, reply) {
        if (sent.action.op === "commit") {
            expect(reply?.committed, "commit-succeeds").toEqual(true);
            if (reply?.committed) w.state.latest = sent.action.which;
            w.state.wroteThisStep = true;
        }
        const fired = reply?.fired === true;
        if (sent.action.op === "tick") w.state.wroteThisStep = fired;
    },
    check(w) {
        if (!w.state.wroteThisStep || w.state.latest === null) return;
        expect(
            w.snapshots.saver.loadedClues,
            "latest-snapshot-is-in-storage"
        ).toEqual(SNAPSHOTS[w.state.latest].clues.map(({ id }) => id));
    },
});
