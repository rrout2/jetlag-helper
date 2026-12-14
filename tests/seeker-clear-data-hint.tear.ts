import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "dismissAskHint" },
    // Cancelling the confirmation must not reset any local state.
    { op: "cancelClearLocalData" },
    { op: "reload" },
    // Starting a fresh game keeps the hint dismissed.
    { op: "startNewGame" },
    { op: "reload" },
    // Confirming Clear local data resets the hint like every other local record.
    { op: "clearLocalData" },
    { op: "reload" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-clear-data-hint",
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
        snapshots: { SeekerSnapshot };
    }) {
        if (step === 1) {
            expect(snapshot.askHint, "hint-dismissed").toEqual(false);
            expect(snapshot.hintDismissed, "hint-dismissal-saved").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.askHint, "cancelled-clear-keeps-hint-hidden").toEqual(false);
            expect(snapshot.hintDismissed, "cancelled-clear-keeps-dismissal").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.askHint, "cancelled-clear-dismissal-survives-reload")
                .toEqual(false);
            expect(snapshot.hintDismissed, "cancelled-clear-dismissal-stored").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.askHint, "new-game-keeps-hint-hidden").toEqual(false);
            expect(snapshot.hintDismissed, "new-game-keeps-dismissal").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.askHint, "new-game-dismissal-survives-reload").toEqual(false);
            expect(snapshot.hintDismissed, "new-game-dismissal-stored").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.askHint, "confirmed-clear-shows-hint-again").toEqual(true);
            expect(snapshot.hintDismissed, "confirmed-clear-removes-dismissal").toEqual(false);
        }
        if (step === 7) {
            expect(snapshot.askHint, "reappeared-hint-survives-reload").toEqual(true);
            expect(snapshot.hintDismissed, "cleared-dismissal-stays-cleared")
                .toEqual(false);
        }
    },
});
