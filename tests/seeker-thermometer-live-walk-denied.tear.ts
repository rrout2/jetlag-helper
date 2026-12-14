import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    manualThermometer,
    type ManualThermometerAction,
    type ManualThermometerSnapshot,
} from "./thermometerManualHost";

const FAR = { latitude: 37.783, longitude: -122.4194 };

const ACTIONS: ManualThermometerAction[] = [
    { op: "mockLocation", mode: "denied" },
    { op: "openThermometer" },
    // No GPS start: the seeker places one, then starts the walk.
    { op: "placeStart" },
    { op: "setTargetPreset", miles: 0.5 },
    { op: "startWalk" },
    { op: "placeFinish" },
    // A manual completion wins over a later fix.
    { op: "moveLocation", at: FAR },
    { op: "confirmFinish" },
    { op: "answer", answer: "exclude" },
];

export default test<
    ManualThermometerAction,
    Record<string, never>,
    { manualThermometer: typeof manualThermometer }
>({
    id: "seeker-thermometer-live-walk-denied",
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
        if (step === 3) {
            expect(snapshot.startPinned, "manual-start-is-pinned").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.walkPresent, "walk-starts-without-gps").toEqual(true);
            expect(snapshot.walk?.finish, "no-live-finish-without-location").toEqual(null);
            expect(snapshot.progressMiles, "progress-waits-for-a-finish").toEqual(null);
            expect(snapshot.answerDisabled, "unfinished-walk-cannot-be-answered").toEqual(true);
            expect(snapshot.directions?.includes("Place the finish"), "manual-completion-is-offered")
                .toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.walk?.finishSource, "placed-finish-is-manual").toEqual("manual");
            expect(snapshot.walk?.finishConfirmed, "placed-finish-waits-for-confirmation")
                .toEqual(false);
            expect(snapshot.answerDisabled, "manual-finish-cannot-be-answered-yet").toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.walk?.finishSource, "a-later-fix-does-not-overwrite-manual").toEqual("manual");
            expect(snapshot.progressMiles !== null && snapshot.progressMiles > 0,
                "manual-finish-shows-progress").toEqual(true);
        }
        if (step === 8) {
            expect(snapshot.walk?.finishConfirmed, "manual-finish-confirms").toEqual(true);
            expect(snapshot.answerDisabled, "confirmed-manual-walk-can-be-answered").toEqual(false);
        }
        if (step === 9) {
            expect(snapshot.walkPresent, "answering-clears-the-walk").toEqual(false);
            expect(snapshot.kinds, "colder-records-a-thermometer-clue").toEqual(["thermometer"]);
            expect(snapshot.answers, "colder-is-an-exclusion").toEqual(["exclude"]);
            expect(snapshot.panel, "answer-returns-to-the-map").toEqual(null);
        }
    },
});
