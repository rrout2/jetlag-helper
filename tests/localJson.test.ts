import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { readStoredJson, readStoredRecord } from "../src/utils/localJson.ts";

function useStorage(t: TestContext, entries: Record<string, string>) {
    const stored = new Map(Object.entries(entries));
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
            getItem: (name: string) => stored.get(name) ?? null,
        },
    });
    t.after(() => {
        if (original) Object.defineProperty(globalThis, "localStorage", original);
        else Reflect.deleteProperty(globalThis, "localStorage");
    });
}

test("a record is only returned when it is a JSON object", (t) => {
    useStorage(t, {
        object: JSON.stringify({ version: 2, clues: [] }),
        array: JSON.stringify([1, 2]),
        scalar: JSON.stringify("game"),
        broken: "{not json",
    });
    assert.deepEqual(readStoredRecord("object"), { version: 2, clues: [] });
    assert.equal(readStoredRecord("array"), null);
    assert.equal(readStoredRecord("scalar"), null);
    assert.equal(readStoredRecord("missing"), null);
    t.mock.method(console, "error", () => {});
    assert.equal(readStoredRecord("broken"), null);
});

test("raw JSON reads keep arrays for callers that expect them", (t) => {
    useStorage(t, { archives: JSON.stringify([{ id: "a" }]) });
    assert.deepEqual(readStoredJson("archives"), [{ id: "a" }]);
    assert.equal(readStoredJson("missing"), null);
});
