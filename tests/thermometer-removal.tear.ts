import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "mockLocation", mode: "fixed" },
    { op: "askThermometerClue" },
    { op: "openClues" },
    { op: "removeClue", index: 0 },
    { op: "reload" },
    { op: "openClues" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "thermometer-removal",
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
            expect(snapshot.rows.map(({ kind }) => kind), "removable-thermometer-in-log").toEqual([
                "thermometer",
            ]);
        }
        if (step === 4) {
            expect(snapshot.clues, "removing-thermometer-removes-clue").toEqual(0);
            expect(snapshot.remainingText?.startsWith("100%"), "area-restored").toEqual(true);
            expect(snapshot.remainingOverlay, "nothing-left-to-outline").toEqual(false);
        }
        if (step === 5) {
            expect(snapshot.clues, "removal-survives-reload").toEqual(0);
            expect(snapshot.remainingText?.startsWith("100%"), "restored-area-survives-reload")
                .toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.rows, "empty-log-after-removal").toEqual([]);
        }
    },
});
