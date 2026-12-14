import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
    DRAFT_STORAGE_KEY,
    clearQuestionDraft,
    loadQuestionDraft,
    saveQuestionDraft,
} from "../src/utils/questionDraft.ts";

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

test("a radar draft round-trips its center and radius under its own key", (t) => {
    const stored = useStorage(t);
    const draft = {
        kind: "radar" as const,
        center: { longitude: -122.4194, latitude: 37.7749 },
        radius: "2.5",
    };

    saveQuestionDraft(draft);

    assert.deepEqual(loadQuestionDraft(), draft);
    assert.ok(stored.has(DRAFT_STORAGE_KEY));
    assert.notEqual(DRAFT_STORAGE_KEY, "jetlag-helper-state");
    assert.notEqual(DRAFT_STORAGE_KEY, "jetlag-helper-preferences");
});

test("a draft with no center still keeps the radius while the seeker plans", (t) => {
    useStorage(t);
    saveQuestionDraft({ kind: "radar", center: null, radius: "0.5" });
    assert.deepEqual(loadQuestionDraft(), {
        kind: "radar",
        center: null,
        radius: "0.5",
    });
});

test("a thermometer draft round-trips both endpoints and its target", (t) => {
    const stored = useStorage(t);
    const draft = {
        kind: "thermometer" as const,
        start: { longitude: -122.4194, latitude: 37.7749 },
        finish: { longitude: -122.4094, latitude: 37.7849 },
        target: "1",
    };

    saveQuestionDraft(draft);

    assert.deepEqual(loadQuestionDraft(), draft);
    assert.ok(stored.has(DRAFT_STORAGE_KEY));
});

test("a thermometer draft can be saved before either endpoint is placed", (t) => {
    useStorage(t);
    saveQuestionDraft({
        kind: "thermometer",
        start: null,
        finish: null,
        target: "2",
    });
    assert.deepEqual(loadQuestionDraft(), {
        kind: "thermometer",
        start: null,
        finish: null,
        target: "2",
    });
});

test("invalid or unknown drafts are ignored", (t) => {
    useStorage(t, {
        [DRAFT_STORAGE_KEY]: JSON.stringify({
            kind: "radar",
            center: { longitude: "west", latitude: 37.7 },
            radius: "1",
        }),
    });
    assert.equal(loadQuestionDraft(), null);

    useStorage(t, {
        [DRAFT_STORAGE_KEY]: JSON.stringify({ kind: "volcano", radius: "1" }),
    });
    assert.equal(loadQuestionDraft(), null);
});

test("discarding removes the saved draft", (t) => {
    const stored = useStorage(t);
    saveQuestionDraft({
        kind: "radar",
        center: { longitude: -122.4, latitude: 37.7 },
        radius: "1",
    });

    clearQuestionDraft();

    assert.equal(loadQuestionDraft(), null);
    assert.equal(stored.has(DRAFT_STORAGE_KEY), false);
});
