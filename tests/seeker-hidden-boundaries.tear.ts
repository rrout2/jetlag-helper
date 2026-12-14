import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 0.25 } },
    { op: "openLayers" },
    { op: "toggleClueBoundaries" },
    { op: "closePanel" },
    // With boundaries hidden, tapping their old position opens nothing.
    { op: "clickHiddenBoundary", index: 0 },
    { op: "openClues" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-hidden-boundaries",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act({ hosts }, action) {
        hosts.seeker.send(action);
    },
    check({ step, snapshots: { seeker: snapshot } }: {
        step: number;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 3) {
            expect(snapshot.clueBoundariesVisible, "boundaries-hidden").toEqual(false);
        }
        if (step === 5) {
            expect(snapshot.panel, "hidden-boundary-opens-nothing").toEqual(null);
            expect(snapshot.inspectedClue, "hidden-boundary-inspects-nothing").toEqual(null);
        }
        if (step === 6) {
            expect(snapshot.panel, "clue-log-still-reachable").toEqual("clues");
            expect(snapshot.rows.length, "clue-remains-in-log").toEqual(1);
            expect(snapshot.inspectedClue, "clue-not-inspected-by-hidden-tap").toEqual(null);
        }
    },
});
