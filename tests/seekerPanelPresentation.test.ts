import assert from "node:assert/strict";
import test from "node:test";

import {
    correctionPanelProps,
    isQuestionPanelView,
    seekerPanelMeta,
} from "../src/utils/seekerPanelPresentation.ts";

const BASE = {
    answerReviewReady: true,
    showingPendingDetail: false,
    viewedPending: null,
    pendingCount: 0,
    clueCount: 0,
    matchingIsDistrict: false,
};

test("panel headers describe the clue log, question types and answer review", () => {
    assert.equal(seekerPanelMeta({ ...BASE, panelView: null }), null);
    assert.deepEqual(seekerPanelMeta({ ...BASE, panelView: "ask" }), {
        kicker: "Ask",
        title: "New question",
    });
    assert.deepEqual(
        seekerPanelMeta({ ...BASE, panelView: "matching", matchingIsDistrict: true }),
        { kicker: "Ask · Matching", title: "District" }
    );
    assert.deepEqual(seekerPanelMeta({ ...BASE, panelView: "clues", clueCount: 1 }), {
        kicker: "1 clue",
        title: "Clue log",
    });
    assert.deepEqual(
        seekerPanelMeta({ ...BASE, panelView: "clues", clueCount: 2, pendingCount: 1 }),
        { kicker: "1 awaiting · 2 clues", title: "Clue log" }
    );
    assert.deepEqual(
        seekerPanelMeta({ ...BASE, panelView: "answer-review", answerReviewReady: false }),
        { kicker: "Answer link", title: "Can’t record answer" }
    );
    assert.equal(isQuestionPanelView("clues"), false);
    assert.equal(isQuestionPanelView("thermometer"), true);
});

test("only the correcting question panel receives the correction error and replace handler", () => {
    const question = {
        kind: "radar" as const,
        center: { longitude: -122.4, latitude: 37.7 },
        radiusMiles: 1,
    };
    const replaced: unknown[] = [];
    let cancelled = 0;
    const correction = { questionKind: "matching" as const, error: "Fix it" };
    const input = {
        correction,
        readyQuestion: question,
        onReplace: (kind: string, value: unknown) => replaced.push([kind, value]),
        onCancel: () => { cancelled += 1; },
    };

    const matching = correctionPanelProps({ ...input, kind: "matching" });
    assert.equal(matching.correctingPending, true);
    assert.equal(matching.replaceError, "Fix it");
    matching.onReplacePending();
    assert.deepEqual(replaced, [["matching", question]]);
    matching.onCancelCorrection();
    assert.equal(cancelled, 1);

    const radar = correctionPanelProps({ ...input, kind: "radar" });
    assert.equal(radar.correctingPending, false);
    assert.equal(radar.replaceError, null);
});

test("floating control respects panel state, placement and geometry", async () => {
    const { floatingControl } = await import("../src/utils/seekerPanelPresentation.ts");
    const base = { geometrySafe: true, placementActive: false, showingPendingDetail: false };
    for (const panelView of [null, "clues", "settings"] as const) {
        assert.equal(floatingControl({ ...base, panelView }), "ask");
    }
    for (const panelView of ["ask", "radar", "matching", "thermometer"] as const) {
        assert.equal(floatingControl({ ...base, panelView }), "close");
    }
    assert.equal(floatingControl({ ...base, panelView: "ask", geometrySafe: false }), null);
    assert.equal(floatingControl({ ...base, panelView: "radar", placementActive: true }), null);
    assert.equal(floatingControl({ ...base, panelView: "matching", showingPendingDetail: true }), null);
    assert.equal(floatingControl({ ...base, panelView: "pending" }), null);
    assert.equal(floatingControl({ ...base, panelView: "answer-review" }), null);
});
