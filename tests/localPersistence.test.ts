import assert from "node:assert/strict";
import test from "node:test";

import { createDelayedSaver } from "../src/utils/localPersistence.ts";

test("a synchronous commit clears a stale debounce timer and updates the flush snapshot", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const writes: string[] = [];
    const saver = createDelayedSaver<string>((value) => {
        writes.push(value);
        return true;
    }, 1_000);

    saver.schedule("stale");
    assert.equal(saver.commit("committed"), true);
    assert.deepEqual(writes, ["committed"]);

    // The timer armed for the previous value must not fire after the commit.
    t.mock.timers.tick(1_000);
    assert.deepEqual(writes, ["committed"]);

    // A pagehide flush after the commit writes the new snapshot, not the old one.
    saver.flush();
    assert.deepEqual(writes, ["committed", "committed"]);
    saver.cancel();
});

test("a failed synchronous commit reports failure and does not replace the snapshot", () => {
    const writes: string[] = [];
    let fail = true;
    const saver = createDelayedSaver<string>((value) => {
        writes.push(value);
        if (fail) return false;
        return true;
    });

    saver.schedule("previous");
    assert.equal(saver.commit("next"), false);
    fail = false;
    saver.flush();
    assert.deepEqual(writes, ["next", "previous"]);
    saver.cancel();
});
