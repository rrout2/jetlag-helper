import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { ARCHIVES_STORAGE_KEY } from "../src/utils/gameArchives.ts";
import {
    HIDER_LOCATION_STORAGE_KEY,
    clearHiderLocation,
    loadHiderLocation,
    saveHiderLocation,
} from "../src/utils/hiderLocation.ts";
import { DRAFT_STORAGE_KEY } from "../src/utils/questionDraft.ts";
import {
    GAME_STORAGE_KEY,
    PREFERENCES_STORAGE_KEY,
    clearSavedGameRecord,
} from "../src/utils/saveState.ts";

const POINT = { longitude: -122.4194, latitude: 37.7749 };

function useStorage(t: TestContext, initial: Record<string, string> = {}) {
    const stored = new Map(Object.entries(initial));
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

test("a confirmed Hider location round-trips under its own key", (t) => {
    const stored = useStorage(t);

    saveHiderLocation(POINT);

    assert.deepEqual(loadHiderLocation(), POINT);
    assert.ok(stored.has(HIDER_LOCATION_STORAGE_KEY));
    assert.equal(stored.size, 1);
    for (const key of [
        GAME_STORAGE_KEY,
        PREFERENCES_STORAGE_KEY,
        ARCHIVES_STORAGE_KEY,
        DRAFT_STORAGE_KEY,
    ]) {
        assert.notEqual(HIDER_LOCATION_STORAGE_KEY, key);
    }
});

test("a malformed saved Hider location is rejected instead of crashing the map", (t) => {
    for (const raw of [
        "not json",
        "null",
        "{}",
        "[]",
        JSON.stringify({ longitude: "west", latitude: 37.7749 }),
        JSON.stringify({ longitude: 181, latitude: 37.7749 }),
        JSON.stringify({ longitude: -122.4194, latitude: -91 }),
    ]) {
        useStorage(t, { [HIDER_LOCATION_STORAGE_KEY]: raw });
        assert.equal(loadHiderLocation(), null, raw);
    }
});

test("clearing the Hider location leaves every other record alone", (t) => {
    const stored = useStorage(t, {
        [GAME_STORAGE_KEY]: JSON.stringify({ version: 2, clues: [] }),
        [HIDER_LOCATION_STORAGE_KEY]: JSON.stringify(POINT),
    });

    clearHiderLocation();

    assert.equal(loadHiderLocation(), null);
    assert.equal(stored.has(HIDER_LOCATION_STORAGE_KEY), false);
    assert.equal(stored.has(GAME_STORAGE_KEY), true);
});

test("starting a new Seeker game keeps the private Hider location", (t) => {
    useStorage(t, {
        [GAME_STORAGE_KEY]: JSON.stringify({ version: 2, clues: [] }),
    });
    saveHiderLocation(POINT);

    clearSavedGameRecord();

    assert.deepEqual(loadHiderLocation(), POINT);
});
