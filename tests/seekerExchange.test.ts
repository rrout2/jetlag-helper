import assert from "node:assert/strict";
import test from "node:test";

import type { ConfiguredQuestion } from "../src/utils/questionOutcome.ts";
import {
    focusTargetsPending,
    pendingFocusTargetId,
    resolveExchangeQuestions,
} from "../src/utils/seekerExchange.ts";

const RADAR: ConfiguredQuestion = {
    kind: "radar",
    center: { latitude: 37.7749, longitude: -122.4194 },
    radiusMiles: 1,
};
const MATCHING: ConfiguredQuestion = {
    kind: "matching",
    area: {
        type: "Polygon",
        coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
    },
};
const THERMOMETER: ConfiguredQuestion = {
    kind: "thermometer",
    area: {
        type: "Polygon",
        coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
    },
};

test("each open panel resolves one configured question and one ready question", () => {
    const base = {
        radarQuestion: RADAR,
        radarReady: true,
        matchingQuestion: MATCHING,
        matchingReady: true,
        thermometer: THERMOMETER,
        thermometerReady: true,
    };
    assert.deepEqual(resolveExchangeQuestions({ ...base, panelView: "radar" }), {
        panelQuestion: RADAR,
        readyQuestion: RADAR,
    });
    assert.deepEqual(resolveExchangeQuestions({ ...base, panelView: "matching" }), {
        panelQuestion: MATCHING,
        readyQuestion: MATCHING,
    });
    assert.deepEqual(resolveExchangeQuestions({ ...base, panelView: "thermometer" }), {
        panelQuestion: THERMOMETER,
        readyQuestion: THERMOMETER,
    });
    assert.deepEqual(resolveExchangeQuestions({ ...base, panelView: "clues" }), {
        panelQuestion: null,
        readyQuestion: null,
    });
    assert.deepEqual(resolveExchangeQuestions({ ...base, panelView: null }), {
        panelQuestion: null,
        readyQuestion: null,
    });
});

test("a detail or correction focus targets exactly its pending question id", () => {
    const detail = { kind: "pending-detail" as const, id: "pending-1" };
    const correction = { kind: "correction" as const, targetId: "pending-1" };
    assert.equal(pendingFocusTargetId(detail), "pending-1");
    assert.equal(pendingFocusTargetId(correction), "pending-1");
    assert.equal(pendingFocusTargetId(null), null);
    assert.equal(focusTargetsPending(detail, "pending-1"), true);
    assert.equal(focusTargetsPending(correction, "pending-1"), true);
    assert.equal(focusTargetsPending(correction, "pending-2"), false);
    assert.equal(focusTargetsPending(null, "pending-1"), false);
});

test("an unfinished or unavailable preview keeps the panel question but not a ready question", () => {
    const base = {
        radarQuestion: RADAR,
        radarReady: true,
        matchingQuestion: MATCHING,
        matchingReady: true,
        thermometer: THERMOMETER,
        thermometerReady: true,
    };
    assert.deepEqual(
        resolveExchangeQuestions({ ...base, panelView: "radar", radarReady: false }),
        { panelQuestion: RADAR, readyQuestion: null }
    );
    assert.deepEqual(
        resolveExchangeQuestions({ ...base, panelView: "matching", matchingReady: false }),
        { panelQuestion: MATCHING, readyQuestion: null }
    );
    assert.deepEqual(
        resolveExchangeQuestions({ ...base, panelView: "thermometer", thermometerReady: false }),
        { panelQuestion: THERMOMETER, readyQuestion: null }
    );
    assert.deepEqual(
        resolveExchangeQuestions({
            ...base,
            panelView: "matching",
            matchingQuestion: null,
            matchingReady: true,
        }),
        { panelQuestion: null, readyQuestion: null }
    );
});
