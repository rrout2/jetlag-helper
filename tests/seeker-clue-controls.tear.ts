import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 0.25 } },
    { op: "toggleClue", index: 0 },
    { op: "reload" },
    { op: "toggleClue", index: 0 },
    { op: "removeClue", index: 0 },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-clue-controls",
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
            expect(snapshot.clues, "radar-saved").toEqual(1);
            expect(snapshot.activeClues, "radar-active").toEqual(1);
            expect(snapshot.conflict, "keep-is-not-empty").toEqual(false);
            expect(snapshot.remainingOverlay, "keep-draws-area").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.clues, "disabled-clue-kept").toEqual(1);
            expect(snapshot.activeClues, "disabled-clue-inactive").toEqual(0);
            expect(snapshot.enabled, "disabled-flag-saved").toEqual([false]);
            expect(snapshot.rows.map(({ enabled }) => enabled), "log-shows-disabled").toEqual([
                false,
            ]);
            expect(snapshot.remainingOverlay, "no-active-clues-draws-nothing").toEqual(false);
            expect(snapshot.conflict, "disabled-clue-cannot-conflict").toEqual(false);
        }
        if (step === 3) {
            expect(snapshot.clues, "disabled-clue-persists").toEqual(1);
            expect(snapshot.enabled, "disabled-flag-persists").toEqual([false]);
            expect(snapshot.activeClues, "still-inactive-after-reload").toEqual(0);
            expect(snapshot.rows, "closed-log-has-no-rows").toEqual([]);
        }
        if (step === 4) {
            expect(snapshot.activeClues, "re-enabled-clue-active").toEqual(1);
            expect(snapshot.enabled, "re-enabled-flag-saved").toEqual([true]);
            expect(snapshot.rows.map(({ enabled }) => enabled), "log-shows-enabled").toEqual([true]);
            expect(snapshot.remainingOverlay, "re-enable-redraws-area").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.clues, "removed-clue-gone").toEqual(0);
            expect(snapshot.activeClues, "removed-clue-inactive").toEqual(0);
            expect(snapshot.remainingOverlay, "remove-clears-area").toEqual(false);
            expect(snapshot.rows, "remove-clears-log").toEqual([]);
        }
    },
});
