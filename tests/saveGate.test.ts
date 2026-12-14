import assert from "node:assert/strict";
import test from "node:test";
import { createSaveGate } from "../src/utils/saveGate.ts";

test("a guarded writer saves until the gate is suspended", () => {
    const gate = createSaveGate();
    const writes: string[] = [];
    const save = gate.guard((value: string) => writes.push(value));

    save("first");
    gate.suspend();
    save("second");

    assert.deepEqual(writes, ["first"]);
    assert.equal(gate.suspended, true);
});

test("suspension is scoped to its own gate", () => {
    const clearing = createSaveGate();
    const playing = createSaveGate();
    const writes: string[] = [];
    clearing.suspend();
    playing.guard((value: string) => writes.push(value))("kept");

    assert.deepEqual(writes, ["kept"]);
    assert.equal(clearing.suspended, true);
    assert.equal(playing.suspended, false);
});
