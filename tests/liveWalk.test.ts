import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import {
    ACTIVE_WALK_STORAGE_KEY,
    clearActiveWalk,
    loadActiveWalk,
    sameActiveWalk,
    saveActiveWalk,
    walkProgressFraction,
    walkProgressMiles,
    walkReachedTarget,
    walkTargetMiles,
    walkWithLocation,
    type ActiveWalk,
} from "../src/utils/liveWalk.ts";

const START = { longitude: -122.4194, latitude: 37.7749 };
const BLOCK = { longitude: -122.4144, latitude: 37.7749 };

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

function walk(overrides: Partial<ActiveWalk> = {}): ActiveWalk {
    return {
        start: START,
        target: "1",
        finish: null,
        finishSource: "live",
        finishConfirmed: false,
        ...overrides,
    };
}

test("an active walk round-trips under its own key, apart from the draft", (t) => {
    const stored = useStorage(t);
    const active = walk({ finish: BLOCK });

    saveActiveWalk(active);

    assert.deepEqual(loadActiveWalk(), active);
    assert.ok(stored.has(ACTIVE_WALK_STORAGE_KEY));
    assert.notEqual(ACTIVE_WALK_STORAGE_KEY, "jetlag-helper-question-draft");
    assert.notEqual(ACTIVE_WALK_STORAGE_KEY, "jetlag-helper-state");
});

test("a malformed active walk is rejected instead of crashing the map", (t) => {
    useStorage(t, {
        [ACTIVE_WALK_STORAGE_KEY]: JSON.stringify({
            start: { longitude: "west" },
            target: "1",
            finish: null,
            finishSource: "live",
            finishConfirmed: false,
        }),
    });

    assert.equal(loadActiveWalk(), null);
});

test("cancelling clears only the active walk", (t) => {
    const stored = useStorage(t, { "jetlag-helper-question-draft": "kept" });
    saveActiveWalk(walk());

    clearActiveWalk();

    assert.equal(loadActiveWalk(), null);
    assert.equal(stored.get("jetlag-helper-question-draft"), "kept");
});

test("progress is straight-line displacement from the fixed start", () => {
    const outbound = walkProgressMiles(walk({ finish: BLOCK }));
    assert.ok(outbound !== null && outbound > 0.2 && outbound < 0.4);
    assert.equal(walkProgressMiles(walk({ finish: START })), 0);
});

test("doubling back reduces progress instead of accumulating distance", () => {
    const outbound = walkProgressMiles(walk({ finish: BLOCK })) ?? 0;
    const returned = walkProgressMiles(walk({ finish: START })) ?? 0;

    assert.ok(returned < outbound);
    assert.ok(walkReachedTarget(walk({ finish: BLOCK, target: "0.2" })));
    assert.equal(walkReachedTarget(walk({ finish: START, target: "0.2" })), false);
});

test("a live fix moves the finish until the walk is confirmed", () => {
    const live = walkWithLocation(walk(), BLOCK);
    assert.deepEqual(live.finish, BLOCK);

    const confirmed = walk({ finish: START, finishConfirmed: true });
    assert.equal(sameActiveWalk(walkWithLocation(confirmed, BLOCK), confirmed), true);
});

test("a manual finish keeps the seeker's correction against later fixes", () => {
    const manual = walkWithLocation(
        walk({ finishSource: "manual", finish: START }),
        BLOCK
    );

    assert.deepEqual(manual.finish, START);
});

test("the walk progress is a share of a positive target", () => {
    const active = walk({ finish: BLOCK, target: "1" });
    const progress = walkProgressFraction(active);
    assert.ok(progress !== null && progress > 0 && progress < 1);
    assert.equal(walkTargetMiles(walk({ target: "0" })), null);
    assert.equal(walkTargetMiles(walk({ target: "" })), null);
    assert.equal(walkProgressFraction(walk({ target: "0" })), null);
});

test("a walk whose saved points are outside the globe is rejected", (t) => {
    useStorage(t, {
        [ACTIVE_WALK_STORAGE_KEY]: JSON.stringify({
            start: { longitude: 181, latitude: 37.77 },
            target: "1",
            finish: { longitude: -122.4, latitude: 37.7 },
            finishSource: "manual",
            finishConfirmed: true,
        }),
    });
    assert.equal(loadActiveWalk(), null);

    useStorage(t, {
        [ACTIVE_WALK_STORAGE_KEY]: JSON.stringify({
            start: { longitude: -122.4, latitude: 37.7 },
            target: "1",
            finish: { longitude: -122.4, latitude: -100 },
            finishSource: "manual",
            finishConfirmed: true,
        }),
    });
    assert.equal(loadActiveWalk(), null);
});
