import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    manualThermometer,
    type ManualThermometerAction,
    type ManualThermometerSnapshot,
} from "./thermometerManualHost";

const ACTIONS: ManualThermometerAction[] = [
    // GPS seeds the start; the finish is always placed manually.
    { op: "mockLocation", mode: "fixed" },
    { op: "openThermometer" },
    { op: "setTargetPreset", miles: 0.5 },
    { op: "placeFinish" },
    // Browsing both outcomes is reversible and records nothing.
    { op: "selectPreview", answer: "keep" },
    { op: "selectPreview", answer: "exclude" },
    // A custom target must stay positive; restoring a preset recovers.
    { op: "setTargetCustom", miles: "0" },
    { op: "setTargetPreset", miles: 0.5 },
    // Collapse, close and reload all preserve the single draft.
    { op: "collapse" },
    { op: "reopen" },
    { op: "close" },
    { op: "reload" },
    { op: "openThermometer" },
    { op: "resume" },
    // Coincident endpoints are rejected without losing the old finish.
    { op: "placeStart" },
    { op: "placeFinishAtStart" },
    { op: "placeFinish" },
    // Record Colder, then undo from the map summary.
    { op: "answer", answer: "exclude" },
    { op: "undo" },
];

type WorldState = {
    preview: { keep: number | null; exclude: number | null } | null;
    setTargetMiles: string | null;
};

function roughly(a: number | null, b: number | null, tolerance = 1.1): boolean {
    return a !== null && b !== null && Math.abs(a - b) <= tolerance;
}

function draftOf(snapshot: ManualThermometerSnapshot) {
    return snapshot.draft?.kind === "thermometer" ? snapshot.draft : null;
}

export default test<
    ManualThermometerAction,
    WorldState,
    { manualThermometer: typeof manualThermometer }
>({
    id: "seeker-thermometer-manual",
    maxSteps: ACTIONS.length,
    hosts: { manualThermometer },
    state: () => ({ preview: null, setTargetMiles: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "answer") {
            // The snapshot predates the answer, so keep the last preview to
            // compare it with the recorded result.
            world.state.preview = world.snapshots.manualThermometer.preview;
        }
        if (action.op === "setTargetPreset") {
            world.state.setTargetMiles = String(action.miles);
        }
        world.hosts.manualThermometer.send(action);
    },
    check({ step, state, snapshots: { manualThermometer: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { manualThermometer: ManualThermometerSnapshot };
    }) {
        const draft = draftOf(snapshot);

        if (step === 2) {
            expect(snapshot.panel, "thermometer-opens").toEqual("thermometer");
            expect(snapshot.startPinned, "gps-start-captured").toEqual(true);
            expect(snapshot.startStatus?.includes("not pinned"), "start-has-a-point").toEqual(false);
            expect(snapshot.finishPinned, "finish-not-placed-yet").toEqual(false);
            expect(snapshot.divider, "no-divider-without-both-endpoints").toEqual(false);
            expect(snapshot.preview, "no-preview-without-the-finish").toEqual(null);
            expect(snapshot.answerDisabled, "cannot-answer-an-incomplete-walk").toEqual(true);
            expect(draft?.start !== null, "fresh-start-is-in-the-draft").toEqual(true);
            expect(draft?.finish, "no-finish-in-the-fresh-draft").toEqual(null);
        }
        if (step === 3) {
            expect(draft?.target, "preset-target-is-saved").toEqual(state.setTargetMiles);
        }
        if (step === 4) {
            expect(snapshot.finishPinned, "manual-finish-pinned").toEqual(true);
            expect(snapshot.divider, "divider-appears-with-both-endpoints").toEqual(true);
            expect(snapshot.preview?.keep !== null, "hotter-preview-visible").toEqual(true);
            expect(snapshot.preview?.exclude !== null, "colder-preview-visible").toEqual(true);
            expect(
                roughly(
                    (snapshot.preview?.keep ?? 0) + (snapshot.preview?.exclude ?? 0),
                    100
                ),
                "outcome-shares-cover-the-current-area"
            ).toEqual(true);
            expect(snapshot.answerDisabled, "complete-walk-can-be-answered").toEqual(false);
            expect(draft?.finish !== null, "manual-finish-is-saved").toEqual(true);
        }
        if (step === 5 || step === 6) {
            const answer = step === 5 ? "keep" : "exclude";
            expect(snapshot.preview?.selected, "preview-selection-is-reversible")
                .toEqual(answer);
            expect(snapshot.kinds, "preview-records-no-clue").toEqual([]);
            expect(
                snapshot.remainingText?.startsWith("100%"),
                "preview-keeps-the-search-area"
            ).toEqual(true);
            expect(snapshot.summary, "preview-shows-no-result").toEqual(null);
        }
        if (step === 7) {
            expect(
                snapshot.targetError?.includes("positive"),
                "zero-custom-target-is-rejected"
            ).toEqual(true);
            expect(snapshot.preview, "invalid-target-has-no-preview").toEqual(null);
            expect(snapshot.answerDisabled, "invalid-target-cannot-submit").toEqual(true);
            expect(snapshot.kinds, "invalid-target-records-nothing").toEqual([]);
        }
        if (step === 8) {
            expect(snapshot.targetError, "preset-clears-the-target-error").toEqual(null);
            expect(snapshot.preview !== null, "valid-preset-restores-the-preview").toEqual(true);
            expect(snapshot.answerDisabled, "valid-preset-can-submit").toEqual(false);
        }
        if (step === 9) {
            expect(snapshot.collapsed, "sheet-collapses").toEqual(true);
            expect(draft?.finish !== null, "collapse-keeps-the-draft").toEqual(true);
        }
        if (step === 10) {
            expect(snapshot.collapsed, "sheet-reopens").toEqual(false);
            expect(draft?.target, "reopen-keeps-the-target").toEqual(state.setTargetMiles);
        }
        if (step === 11) {
            expect(snapshot.panel, "panel-closes-to-map").toEqual(null);
            expect(draft?.start !== null && draft?.finish !== null, "close-keeps-endpoints")
                .toEqual(true);
        }
        if (step === 12) {
            expect(draft?.start !== null && draft?.finish !== null, "reload-keeps-endpoints")
                .toEqual(true);
            expect(draft?.target, "reload-keeps-target").toEqual(state.setTargetMiles);
            expect(snapshot.panel, "reload-starts-on-the-map").toEqual(null);
        }
        if (step === 13) {
            expect(snapshot.panel, "starting-again-offers-the-draft").toEqual("ask");
            expect(draft?.finish !== null, "prompt-leaves-the-draft-alone").toEqual(true);
        }
        if (step === 14) {
            expect(snapshot.panel, "resume-reopens-thermometer").toEqual("thermometer");
            expect(snapshot.startPinned && snapshot.finishPinned, "resume-keeps-both-pins")
                .toEqual(true);
            expect(draft?.target, "resume-keeps-target").toEqual(state.setTargetMiles);
            expect(snapshot.divider, "resume-keeps-the-divider").toEqual(true);
        }
        if (step === 15) {
            expect(draft?.start !== null, "start-can-be-corrected-manually").toEqual(true);
        }
        if (step === 16) {
            expect(
                snapshot.error?.includes("different points"),
                "coincident-endpoints-are-rejected"
            ).toEqual(true);
            expect(snapshot.answerDisabled, "invalid-points-cannot-be-answered").toEqual(true);
            expect(snapshot.finishPinned, "old-finish-is-not-lost").toEqual(true);
        }
        if (step === 17) {
            expect(snapshot.error, "valid-point-clears-the-error").toEqual(null);
            expect(snapshot.preview !== null, "preview-returns-after-correction").toEqual(true);
            expect(snapshot.answerDisabled, "corrected-walk-can-be-answered").toEqual(false);
        }
        if (step === 18) {
            expect(snapshot.panel, "answer-returns-to-the-map").toEqual(null);
            expect(snapshot.kinds, "colder-records-a-thermometer-clue").toEqual(["thermometer"]);
            expect(snapshot.answers, "colder-is-an-exclusion").toEqual(["exclude"]);
            expect(snapshot.summary?.answer, "summary-names-colder").toEqual("exclude");
            expect(
                roughly(snapshot.summary?.remainingPercent ?? null, state.preview?.exclude ?? null),
                "result-matches-the-colder-preview"
            ).toEqual(true);
            expect(
                roughly(
                    snapshot.summary?.impactPercent ?? null,
                    state.preview?.exclude === null || state.preview?.exclude === undefined
                        ? null
                        : 100 - state.preview.exclude
                ),
                "impact-is-the-eliminated-start-side"
            ).toEqual(true);
        }
        if (step === 19) {
            expect(snapshot.kinds, "undo-removes-the-answer").toEqual([]);
            expect(snapshot.summary, "undo-clears-the-result").toEqual(null);
            expect(
                snapshot.remainingText?.startsWith("100%"),
                "undo-restores-the-search-area"
            ).toEqual(true);
        }
    },
});
