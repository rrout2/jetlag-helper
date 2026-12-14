import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    manualThermometer,
    type ManualThermometerAction,
    type ManualThermometerSnapshot,
} from "./thermometerManualHost";

const GPS = { latitude: 37.7749, longitude: -122.4194 };
const NEAR = { latitude: 37.778, longitude: -122.416 };
const FAR = { latitude: 37.783, longitude: -122.4194 };

const ACTIONS: ManualThermometerAction[] = [
    { op: "mockLocation", mode: "fixed" },
    { op: "openThermometer" },
    { op: "setTargetPreset", miles: 0.5 },
    { op: "startWalk" },
    // Straight-line displacement grows, then shrinks when doubling back.
    { op: "moveLocation", at: NEAR },
    { op: "moveLocation", at: GPS },
    { op: "moveLocation", at: FAR },
    // Crossing the target is only a cue; an explicit confirmation answers.
    { op: "confirmFinish" },
    { op: "close" },
    // Another question's draft must not interrupt the walk.
    { op: "createRadarDraft" },
    { op: "openThermometer" },
    // Reload restores the walk and keeps the separate draft.
    { op: "reload" },
    { op: "openThermometer" },
    // The finish can be corrected and must be confirmed again.
    { op: "adjustFinish" },
    { op: "confirmFinish" },
    // A confirmed walk can wait for the hider instead of being answered.
    { op: "setAside" },
];

type WorldState = Record<string, never>;

function walkOf(snapshot: ManualThermometerSnapshot) {
    return snapshot.walk;
}

export default test<
    ManualThermometerAction,
    WorldState,
    { manualThermometer: typeof manualThermometer }
>({
    id: "seeker-thermometer-live-walk",
    maxSteps: ACTIONS.length,
    hosts: { manualThermometer },
    state: () => ({}),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        world.hosts.manualThermometer.send(action);
    },
    check({ step, snapshots: { manualThermometer: snapshot } }: {
        step: number;
        snapshots: { manualThermometer: ManualThermometerSnapshot };
    }) {
        const walk = walkOf(snapshot);

        if (step === 4) {
            expect(snapshot.walkPresent, "walk-outlives-the-answer-form").toEqual(true);
            expect(walk?.target, "target-is-fixed-in-the-walk").toEqual("0.5");
            expect(walk?.finishConfirmed, "walk-is-not-confirmed-yet").toEqual(false);
            expect(snapshot.answerDisabled, "cannot-answer-before-confirmation").toEqual(true);
            expect(snapshot.cancelWalkVisible, "walk-has-its-own-cancel").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.progressMiles !== null && snapshot.progressMiles > 0,
                "progress-shows-displacement").toEqual(true);
            expect(snapshot.progressMiles !== null && snapshot.progressMiles < 0.5,
                "progress-is-below-the-target").toEqual(true);
            expect(snapshot.targetReached, "target-not-reached-yet").toEqual(false);
        }
        if (step === 6) {
            expect(snapshot.progressMiles, "doubling-back-removes-progress").toEqual(0);
            expect(snapshot.targetReached, "returning-home-is-not-the-target").toEqual(false);
        }
        if (step === 7) {
            expect(snapshot.targetReached, "target-crossing-shows-a-cue").toEqual(true);
            expect(walk?.finishConfirmed, "target-crossing-does-not-confirm").toEqual(false);
            expect(snapshot.answerDisabled, "target-crossing-does-not-answer").toEqual(true);
        }
        if (step === 8) {
            expect(walk?.finishConfirmed, "explicit-confirmation-sticks").toEqual(true);
            expect(snapshot.adjustFinishVisible, "confirmed-finish-can-be-corrected").toEqual(true);
            expect(snapshot.answerDisabled, "confirmed-walk-can-be-answered").toEqual(false);
        }
        if (step === 9) {
            expect(snapshot.panel, "closing-returns-to-the-map").toEqual(null);
            expect(snapshot.walkPresent, "closing-keeps-the-walk").toEqual(true);
        }
        if (step === 10) {
            expect(snapshot.draft?.kind, "another-question-uses-the-draft-slot").toEqual("radar");
            expect(snapshot.walkPresent, "another-question-does-not-end-the-walk").toEqual(true);
            expect(walk?.finishConfirmed, "another-question-keeps-the-confirmation").toEqual(true);
        }
        if (step === 11) {
            expect(snapshot.panel, "walk-reopens-without-a-draft-prompt").toEqual("thermometer");
            expect(snapshot.walkPresent, "reopening-finds-the-walk").toEqual(true);
            expect(snapshot.draft?.kind, "the-other-draft-is-untouched").toEqual("radar");
        }
        if (step === 12) {
            expect(snapshot.panel, "reload-starts-on-the-map").toEqual(null);
            expect(snapshot.walkPresent, "reload-keeps-the-walk").toEqual(true);
            expect(walk?.finishConfirmed, "reload-keeps-the-confirmation").toEqual(true);
            expect(snapshot.draft?.kind, "reload-keeps-the-other-draft").toEqual("radar");
        }
        if (step === 13) {
            expect(snapshot.panel, "reloaded-walk-reopens").toEqual("thermometer");
            expect(snapshot.progressMiles !== null && snapshot.progressMiles >= 0.5,
                "reloaded-walk-keeps-its-final-point").toEqual(true);
        }
        if (step === 14) {
            expect(walk?.finishConfirmed, "adjusting-gives-up-confirmation").toEqual(false);
            expect(walk?.finishSource, "adjusted-finish-becomes-manual").toEqual("manual");
            expect(snapshot.confirmFinishVisible, "corrected-finish-needs-confirmation").toEqual(true);
            expect(snapshot.answerDisabled, "corrected-walk-is-not-answerable").toEqual(true);
        }
        if (step === 15) {
            expect(walk?.finishConfirmed, "corrected-finish-reconfirms").toEqual(true);
            expect(snapshot.answerDisabled, "reconfirmed-walk-is-answerable").toEqual(false);
        }
        if (step === 16) {
            expect(snapshot.walkPresent, "set-aside-clears-the-live-walk").toEqual(false);
            expect(snapshot.pendingCount, "set-aside-queues-the-walk").toEqual(1);
            expect(snapshot.kinds, "set-aside-records-no-clue").toEqual([]);
            expect(snapshot.panel, "set-aside-returns-to-the-map").toEqual(null);
        }
    },
});
