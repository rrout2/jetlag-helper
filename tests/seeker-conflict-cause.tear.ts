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
    // Answers now close to the map, so open the log before reading clue rows.
    { op: "openClues" },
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
            expect(snapshot.remainingOverlay, "conflict-hides-area").toEqual(false);
        }
        if (step === 3) {
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "later-clue-is-first-cause"
            ).toEqual([true, false]);
            expect(snapshot.rows[0].impact, "cause-row-reports-zero-remaining")
                .toEqual("No area left");
            expect(snapshot.remainingText?.startsWith("No possible area"), "badge-reports-zero")
                .toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.conflict, "third-keep-keeps-conflict").toEqual(true);
        }
        if (step === 5) {
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "later-clues-do-not-steal-cause"
            ).toEqual([false, true, false]);
            expect(snapshot.rows[1].impact, "cause-row-still-reports-zero")
                .toEqual("No area left");
        }
        if (step === 6) {
            expect(snapshot.conflict, "remaining-keeps-still-conflict").toEqual(true);
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "cause-moves-to-next-disjoint-keep"
            ).toEqual([true, false, false]);
            expect(snapshot.rows[0].impact, "moved-cause-reports-zero")
                .toEqual("No area left");
        }
    },
});
