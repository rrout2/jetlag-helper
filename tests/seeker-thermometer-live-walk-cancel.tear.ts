import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    manualThermometer,
    type ManualThermometerAction,
    type ManualThermometerSnapshot,
} from "./thermometerManualHost";

const NEAR = { latitude: 37.778, longitude: -122.416 };

const ACTIONS: ManualThermometerAction[] = [
    { op: "mockLocation", mode: "fixed" },
    { op: "openThermometer" },
    { op: "setTargetPreset", miles: 1 },
    { op: "startWalk" },
    { op: "moveLocation", at: NEAR },
    { op: "close" },
    // A separate draft appears while the walk is away.
    { op: "createRadarDraft" },
    { op: "openThermometer" },
    { op: "cancelWalk" },
    { op: "reload" },
];

export default test<
    ManualThermometerAction,
    Record<string, never>,
    { manualThermometer: typeof manualThermometer }
>({
    id: "seeker-thermometer-live-walk-cancel",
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
        if (step === 4) {
            expect(snapshot.walkPresent, "walk-starts").toEqual(true);
            expect(snapshot.walk?.start.latitude, "walk-keeps-the-gps-start").toEqual(37.7749);
        }
        if (step === 5) {
            expect(snapshot.progressMiles !== null && snapshot.progressMiles > 0,
                "walk-tracks-while-open").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.panel, "close-returns-to-the-map").toEqual(null);
            expect(snapshot.walkPresent, "close-keeps-the-walk").toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.draft?.kind, "another-question-claims-the-draft").toEqual("radar");
            expect(snapshot.walkPresent, "the-draft-does-not-replace-the-walk").toEqual(true);
        }
        if (step === 8) {
            expect(snapshot.panel, "walk-reopens-directly").toEqual("thermometer");
            expect(snapshot.draft?.kind, "the-other-draft-remains").toEqual("radar");
        }
        if (step === 9) {
            expect(snapshot.walkPresent, "cancel-removes-the-walk").toEqual(false);
            expect(snapshot.cancelWalkVisible, "cancel-control-is-gone").toEqual(false);
            expect(snapshot.draft?.kind, "cancel-spares-the-other-draft").toEqual("radar");
        }
        if (step === 10) {
            expect(snapshot.panel, "reload-starts-on-the-map").toEqual(null);
            expect(snapshot.walkPresent, "cancelled-walk-does-not-return").toEqual(false);
            expect(snapshot.draft?.kind, "reload-keeps-the-spared-draft").toEqual("radar");
        }
    },
});
