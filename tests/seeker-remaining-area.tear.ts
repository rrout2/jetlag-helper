import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    SECOND_RADAR_POINT,
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 0.25 } },
    {
        op: "addRadar",
        answer: "keep",
        radius: { preset: 0.25 },
        at: SECOND_RADAR_POINT,
    },
    { op: "toggleClue", index: 1 },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-remaining-area",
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
        if (step === 1) {
            expect(snapshot.activeClues, "one-keep-active").toEqual(1);
            expect(snapshot.conflict, "one-keep-has-area").toEqual(false);
            expect(snapshot.remainingOverlay, "one-keep-draws-area").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.activeClues, "two-keeps-active").toEqual(2);
            expect(snapshot.conflict, "disjoint-keeps-conflict").toEqual(true);
            expect(snapshot.remainingOverlay, "empty-area-draws-nothing").toEqual(false);
        }
        if (step === 3) {
            expect(snapshot.activeClues, "one-keep-after-disable").toEqual(1);
            expect(snapshot.conflict, "disable-clears-conflict").toEqual(false);
            expect(snapshot.remainingOverlay, "single-keep-redraws-area").toEqual(true);
        }
    },
});
