import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    SECOND_RADAR_POINT,
    THIRD_RADAR_POINT,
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
    {
        op: "addRadar",
        answer: "keep",
        radius: { preset: 0.25 },
        at: THIRD_RADAR_POINT,
    },
    { op: "openClues" },
    { op: "toggleClue", index: 1 },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-conflict-cause",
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
        if (step === 2) {
            expect(snapshot.conflict, "disjoint-keeps-conflict").toEqual(true);
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "later-clue-is-first-cause"
            ).toEqual([false, true, false]);
            expect(snapshot.remainingOverlay, "conflict-hides-area").toEqual(false);
        }
        if (step === 3) {
            expect(snapshot.conflict, "third-keep-keeps-conflict").toEqual(true);
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "later-clues-do-not-steal-cause"
            ).toEqual([false, true, false]);
        }
        if (step === 4) {
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "open-log-keeps-single-cause"
            ).toEqual([false, true, false]);
        }
        if (step === 5) {
            expect(snapshot.conflict, "remaining-keeps-still-conflict").toEqual(true);
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "cause-moves-to-next-disjoint-keep"
            ).toEqual([false, false, true]);
        }
    },
});
