import assert from "node:assert/strict";
import test from "node:test";
import { MapStatus } from "../src/consts/mapLayers.ts";
import type { QuestionDraft } from "../src/utils/questionDraft.ts";
import {
    draftSummary,
    matchingDraft,
    radarDraft,
    thermometerDraft,
} from "../src/utils/questionDraftPlan.ts";
import { DEFAULT_RADAR_RADIUS } from "../src/utils/questionForms.ts";
import { DEFAULT_THERMOMETER_TARGET } from "../src/utils/thermometerQuestion.ts";

test("an untouched form has no draft to save", () => {
    assert.equal(radarDraft(null, DEFAULT_RADAR_RADIUS), null);
    assert.equal(
        thermometerDraft(null, null, DEFAULT_THERMOMETER_TARGET),
        null
    );
    assert.equal(matchingDraft(null, null, null), null);
});

test("each form saves exactly its own fields", () => {
    const center = { longitude: -122.4194, latitude: 37.7749 };
    assert.deepEqual(radarDraft(center, "2"), { kind: "radar", center, radius: "2" });
    assert.deepEqual(radarDraft(null, "5"), { kind: "radar", center: null, radius: "5" });

    const start = { longitude: -122.42, latitude: 37.72 };
    assert.deepEqual(thermometerDraft(start, null, "3"), {
        kind: "thermometer",
        start,
        finish: null,
        target: "3",
    });

    const selection = { sourceKey: "landmark:6:1:2", label: "Hospital", point: null };
    assert.deepEqual(
        matchingDraft(MapStatus.HOSPITALS, start, selection),
        {
            kind: "matching",
            category: MapStatus.HOSPITALS,
            anchor: start,
            selection,
        }
    );
});

test("the Ask banner summarizes the saved draft without changing it", () => {
    const center = { longitude: -122.4194, latitude: 37.7749 };
    assert.deepEqual(draftSummary(radarDraft(center, "2")), {
        kind: "radar",
        label: "Radar",
        detail: "Center pinned · 2 mi",
    });
    assert.deepEqual(draftSummary(radarDraft(null, "2")), {
        kind: "radar",
        label: "Radar",
        detail: "Radius 2 mi",
    });
    assert.deepEqual(
        draftSummary({
            kind: "thermometer",
            start: center,
            finish: null,
            target: "1",
        }),
        {
            kind: "thermometer",
            label: "Thermometer",
            detail: "1 mi target · start pinned · finish pending",
        }
    );
    assert.deepEqual(
        draftSummary({
            kind: "matching",
            category: MapStatus.LIBRARIES,
            anchor: null,
            selection: {
                sourceKey: "landmark:8:1:2",
                label: "Library",
                point: null,
            },
        }),
        {
            kind: "matching",
            label: "Matching",
            detail: "Libraries · Library",
        }
    );
    assert.equal(draftSummary(null), null);
});

test("a draft's summary is derived only from persisted fields", () => {
    // The same draft always reads back the same summary, so a reload cannot
    // change what the Ask panel promises to resume.
    const draft: QuestionDraft = {
        kind: "matching",
        category: null,
        anchor: { longitude: -122.4, latitude: 37.7 },
        selection: null,
    };
    assert.deepEqual(draftSummary(draft), {
        kind: "matching",
        label: "Matching",
        detail: "No category selected",
    });
});
