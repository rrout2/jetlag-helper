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
    type FinishStepId,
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

    assert.equal(trail.branching, false);
    assert.deepEqual(trail.steps, ["Radius", "Origin", "Preview"]);
    assert.equal(trail.current, 0);
    assert.equal(trail.prompt, "Choose a radius");
    assert.equal(trail.stepAt(1), "origin");
    assert.equal(trail.stepAt(2), "preview");
    assert.equal(trail.stepAt(3), undefined);
});

test("guided trail header maps finish steps to shared finish labels and prompts", () => {
    const branchSteps: Array<[FinishStepId, string[], string]> = [
        ["actions", ["Action"], "Choose an action"],
        ["share", ["Action", "Share"], "Share question"],
        ["manual", ["Action", "Answer"], "Choose the answer"],
        ["confirm", ["Action", "Answer", "Confirm"], "Confirm the answer"],
    ];

    for (const [step, finishLabels, finishPrompt] of branchSteps) {
        const trail = describeGuidedTrail({
            stepIds: RADAR_STEP_IDS,
            labels: radarStepLabels(),
            step,
            prompt: radarPrompt,
        });

        assert.equal(trail.branching, true, `${step} is branching`);
        assert.deepEqual(trail.steps, ["Radius", "Origin", "Preview", ...finishLabels]);
        assert.equal(trail.current, RADAR_STEP_IDS.length + finishLabels.length - 1);
        assert.equal(trail.prompt, finishPrompt);
        assert.equal(trail.stepAt(0), "radius");
        assert.equal(trail.stepAt(RADAR_STEP_IDS.length), "actions");
        assert.equal(trail.stepAt(trail.current), step);
        assert.equal(trail.stepAt(trail.current + 1), undefined);
    }
});

test("finish steps use the shared prompt without calling the panel prompt", () => {
    const calls: string[] = [];
    const trail = describeGuidedTrail({
        stepIds: MATCHING_STEP_IDS,
        labels: matchingStepLabels(true),
        step: "manual",
        prompt: (step) => {
            calls.push(step);
            return matchingPrompt(step, true);
        },
    });

    assert.equal(trail.prompt, "Choose the answer");
    assert.deepEqual(calls, []);
    assert.deepEqual(trail.steps, [
        "Category",
        "District",
        "Preview",
        "Action",
        "Answer",
    ]);
    assert.equal(trail.stepAt(1), "selection");
    assert.equal(trail.stepAt(3), "actions");
    assert.equal(trail.stepAt(4), "manual");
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
            share: "50% remains",
            testId: "radar-preview-keep",
            pressed: true,
        },
        {
            answer: "exclude",
            label: "Outside",
            share: "4.6% remains",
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
        matching.options.map(({ label, share, testId, pressed }) => ({
            label,
            share,
            testId,
            pressed,
        })),
        [
            {
                label: "Same",
                share: "25% remains",
                testId: "matching-preview-keep",
                pressed: false,
            },
            {
                label: "Different",
                share: "—",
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
        thermometer.options.map(({ label, testId, pressed }) => ({
            label,
            testId,
            pressed,
        })),
        [
            {
                label: "Hotter",
                testId: "thermometer-preview-keep",
                pressed: true,
            },
            {
                label: "Colder",
                testId: "thermometer-preview-exclude",
                pressed: false,
            },
        ]
    );
});

