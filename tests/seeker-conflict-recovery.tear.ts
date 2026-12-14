import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    SECOND_RADAR_POINT,
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

// Two disjoint keeps empty the search area. The journey corrects and undoes the
// answer, reloads, reviews the recorded evidence, disables and re-enables the
// cause, then adds an unrelated answer that must not steal the blame.
const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 0.25 } },
    {
        op: "addRadar",
        answer: "keep",
        radius: { preset: 0.25 },
        at: SECOND_RADAR_POINT,
    },
    { op: "undoAnswer" },
    {
        op: "addRadar",
        answer: "keep",
        radius: { preset: 0.25 },
        at: SECOND_RADAR_POINT,
    },
    { op: "reload" },
    { op: "reviewConflict" },
    { op: "toggleClue", index: 0 },
    { op: "toggleClue", index: 0 },
    { op: "addRadar", answer: "keep", radius: { preset: 25 } },
    { op: "reviewConflict" },
    { op: "undoAnswer" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-conflict-recovery",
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
            expect(snapshot.summary?.conflict, "result-reports-conflict").toEqual(true);
            expect(snapshot.summary?.impact, "result-explains-empty-area")
                .toEqual("No possible area remains");
            expect(snapshot.reviewAvailable, "result-offers-review").toEqual(true);
            expect(snapshot.remainingText?.startsWith("No possible area"), "badge-reports-empty")
                .toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.conflict, "undo-clears-conflict").toEqual(false);
            expect(snapshot.clues, "undo-keeps-earlier-answer").toEqual(1);
            expect(snapshot.summary, "undo-dismisses-result").toEqual(null);
        }
        if (step === 4) {
            expect(snapshot.conflict, "re-answer-conflicts-again").toEqual(true);
            expect(snapshot.clues, "evidence-is-retained").toEqual(2);
        }
        if (step === 5) {
            expect(snapshot.conflict, "reload-keeps-conflict").toEqual(true);
            expect(snapshot.clues, "reload-keeps-evidence").toEqual(2);
            expect(snapshot.remainingFitEnabled, "empty-area-cannot-be-fitted").toEqual(false);
            expect(snapshot.reviewAvailable, "reload-offers-review").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.panel, "review-opens-clue-log").toEqual("clues");
            expect(snapshot.inspectedClue, "review-highlights-cause").toEqual(snapshot.ids[1]);
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "first-empty-step-is-the-later-answer"
            ).toEqual([true, false]);
            expect(snapshot.rows[0].impact, "cause-reports-no-area").toEqual("No area left");
            expect(snapshot.rows[0].remaining, "cause-leaves-nothing").toEqual("No area remaining");
            expect(snapshot.conflictDetail?.includes("No possible area remains"), "warning-explains")
                .toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.conflict, "disabling-cause-clears-warning").toEqual(false);
            expect(snapshot.remainingFitEnabled, "recovered-area-can-be-fitted").toEqual(true);
            expect(snapshot.remainingText?.includes("No possible area"), "percentage-is-defined")
                .toEqual(false);
            expect(snapshot.rows[0].enabled, "cause-stays-visible").toEqual(false);
        }
        if (step === 8) {
            expect(snapshot.conflict, "re-enabling-cause-restores-warning").toEqual(true);
            expect(snapshot.rows[0].enabled, "cause-can-be-reenabled").toEqual(true);
            expect(snapshot.rows[0].conflictCause, "same-step-is-still-cause").toEqual(true);
        }
        if (step === 9) {
            expect(snapshot.conflict, "unrelated-answer-does-not-clear").toEqual(true);
            expect(snapshot.clues, "unrelated-answer-is-recorded").toEqual(3);
        }
        if (step === 10) {
            expect(snapshot.panel, "result-review-opens-log").toEqual("clues");
            expect(
                snapshot.rows.map(({ conflictCause }) => conflictCause),
                "unrelated-answer-is-not-blamed"
            ).toEqual([false, true, false]);
            expect(snapshot.inspectedClue, "review-focuses-earlier-cause")
                .toEqual(snapshot.ids[1]);
        }
        if (step === 11) {
            expect(snapshot.clues, "undo-keeps-contradictory-evidence").toEqual(2);
            expect(snapshot.conflict, "undo-keeps-earlier-conflict").toEqual(true);
            expect(snapshot.summary, "undo-dismisses-later-result").toEqual(null);
        }
    },
});
