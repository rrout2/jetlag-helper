import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const LOCATION_A = { latitude: 37.7749, longitude: -122.4194 };
const LOCATION_B = { latitude: 37.7849, longitude: -122.4094 };

// A contradictory answer that came from a pending question must undo back
// into the queue, not just remove the clue.
const ACTIONS: SeekerAction[] = [
    { op: "mockLocation", mode: "fixed" },
    { op: "savePendingRadar", radius: { preset: 0.25 } },
    { op: "moveLocation", at: LOCATION_B },
    { op: "savePendingRadar", radius: { preset: 0.25 } },
    { op: "answerPending", index: 1, answer: "keep" },
    { op: "answerPending", index: 0, answer: "keep" },
    { op: "reviewConflict" },
    { op: "undoAnswer" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-conflict-pending-undo",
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
        if (step === 5) {
            expect(snapshot.pending.count, "first-answer-frees-the-queue").toEqual(1);
            expect(snapshot.clues, "first-answer-is-recorded").toEqual(1);
            expect(snapshot.conflict, "one-pending-answer-has-area").toEqual(false);
        }
        if (step === 6) {
            expect(snapshot.pending.count, "second-answer-frees-the-queue").toEqual(0);
            expect(snapshot.conflict, "pending-answers-can-conflict").toEqual(true);
            expect(snapshot.summary?.conflict, "result-reports-pending-conflict").toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.panel, "review-opens-the-log").toEqual("clues");
            expect(snapshot.conflictDetail?.includes("No possible area remains"), "warning-stays")
                .toEqual(true);
            expect(snapshot.rows.length, "both-answers-stay-in-the-log").toEqual(2);
        }
        if (step === 8) {
            expect(snapshot.conflict, "undo-clears-the-warning").toEqual(false);
            expect(snapshot.clues, "undo-removes-the-answer").toEqual(1);
            // The undone pending question is back in the queue with its
            // captured location and configuration.
            expect(snapshot.pending.count, "undo-restores-the-pending-question").toEqual(1);
            expect(snapshot.pending.radii, "restored-radius-is-stable").toEqual([0.25]);
            expect(
                snapshot.pending.centers[0] !== null &&
                    Math.abs((snapshot.pending.centers[0]?.latitude ?? 0) -
                        LOCATION_A.latitude) < 0.01,
                "restored-question-keeps-its-location"
            ).toEqual(true);
        }
    },
});
