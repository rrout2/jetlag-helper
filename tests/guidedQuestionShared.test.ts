import assert from "node:assert/strict";
import test from "node:test";

import {
    describePreviewOutcomes,
} from "../src/components/GuidedQuestion/previewOutcomes.ts";
import {
    MATCHING_STEP_IDS,
    RADAR_STEP_IDS,
    matchingPrompt,
    matchingStepLabels,
    radarPrompt,
    radarStepLabels,
} from "../src/components/GuidedQuestion/steps.ts";
import {
    describeGuidedTrail,
} from "../src/components/GuidedQuestion/trailHeader.ts";
import type {
    OutcomePreview,
    QuestionPreview,
} from "../src/utils/questionOutcome.ts";

function outcome(
    answer: "keep" | "exclude",
    fractionOfCurrent: number | null
): OutcomePreview {
    return {
        answer,
        area: null,
        fractionOfCurrent,
        fractionOfCity: null,
        conflict: fractionOfCurrent === 0,
    };
}

function preview(
    keepFraction: number | null,
    excludeFraction: number | null
): QuestionPreview {
    return {
        current: { area: null, fractionOfCity: null },
        keep: outcome("keep", keepFraction),
        exclude: outcome("exclude", excludeFraction),
    };
}

test("guided trail header exposes setup steps, current index and panel prompt", () => {
    const trail = describeGuidedTrail({
        stepIds: RADAR_STEP_IDS,
        labels: radarStepLabels(),
        step: "radius",
        prompt: radarPrompt,
    });

    assert.deepEqual(trail.steps, ["Radius", "Origin", "Preview"]);
    assert.equal(trail.current, 0);
    assert.equal(trail.prompt, "Choose a radius");
    assert.equal(trail.stepAt(1), "origin");
    assert.equal(trail.stepAt(2), "preview");
    assert.equal(trail.stepAt(3), undefined);
});

test("guided trail ends at Preview now that finalization stays on one surface", () => {
    const calls: string[] = [];
    const trail = describeGuidedTrail({
        stepIds: MATCHING_STEP_IDS,
        labels: matchingStepLabels(true),
        step: "preview",
        prompt: (step) => {
            calls.push(step);
            return matchingPrompt(step, true);
        },
    });

    assert.equal(trail.prompt, "Preview question");
    assert.deepEqual(calls, ["preview"]);
    assert.deepEqual(trail.steps, ["Category", "District", "Preview"]);
    assert.equal(trail.current, 2);
    assert.equal(trail.stepAt(1), "selection");
    assert.equal(trail.stepAt(2), "preview");
    assert.equal(trail.stepAt(3), undefined);
});

test("radar preview outcomes use answer-kind words, shares and test ids", () => {
    const outcomes = describePreviewOutcomes({
        kind: "radar",
        preview: preview(0.5, 0.046),
        answer: "keep",
    });

    assert.equal(outcomes.groupTestId, "radar-outcomes");
    assert.equal(outcomes.noteTestId, "radar-preview-note");
    assert.deepEqual(outcomes.options, [
        {
            answer: "keep",
            label: "Inside",
            reply: "Yes, inside",
            share: "50% remains",
            percent: "50%",
            meter: 0.5,
            testId: "radar-preview-keep",
            pressed: true,
        },
        {
            answer: "exclude",
            label: "Outside",
            reply: "No, outside",
            share: "4.6% remains",
            percent: "4.6%",
            meter: 0.046,
            testId: "radar-preview-exclude",
            pressed: false,
        },
    ]);
});

test("matching and thermometer previews derive their words and test ids", () => {
    const matching = describePreviewOutcomes({
        kind: "matching",
        preview: preview(0.25, null),
        answer: "exclude",
    });
    assert.equal(matching.groupTestId, "matching-outcomes");
    assert.equal(matching.noteTestId, "matching-preview-note");
    assert.deepEqual(
        matching.options.map(({ label, reply, share, percent, meter, testId, pressed }) => ({
            label,
            reply,
            share,
            percent,
            meter,
            testId,
            pressed,
        })),
        [
            {
                label: "Same",
                reply: "Yes, same",
                share: "25% remains",
                percent: "25%",
                meter: 0.25,
                testId: "matching-preview-keep",
                pressed: false,
            },
            {
                label: "Different",
                reply: "No, different",
                share: "—",
                percent: "—",
                meter: 0,
                testId: "matching-preview-exclude",
                pressed: true,
            },
        ]
    );

    const thermometer = describePreviewOutcomes({
        kind: "thermometer",
        preview: preview(0.01, 0.99),
        answer: "keep",
    });
    assert.equal(thermometer.groupTestId, "thermometer-outcomes");
    assert.equal(thermometer.noteTestId, "thermometer-preview-note");
    assert.deepEqual(
        thermometer.options.map(({ label, reply, percent, testId, pressed }) => ({
            label,
            reply,
            percent,
            testId,
            pressed,
        })),
        [
            {
                label: "Hotter",
                reply: "Hotter",
                percent: "1.0%",
                testId: "thermometer-preview-keep",
                pressed: true,
            },
            {
                label: "Colder",
                reply: "Colder",
                percent: "99%",
                testId: "thermometer-preview-exclude",
                pressed: false,
            },
        ]
    );
});
