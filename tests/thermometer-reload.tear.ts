import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "mockLocation", mode: "fixed" },
    { op: "askThermometerClue" },
    { op: "reload" },
    { op: "openClues" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "thermometer-reload",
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
            expect(snapshot.kinds, "answered-thermometer-saved").toEqual(["thermometer"]);
            expect(snapshot.answers, "colder-answer-saved").toEqual(["exclude"]);
            expect(snapshot.remainingOverlay, "thermometer-narrows-area").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.clues, "thermometer-survives-reload").toEqual(1);
            expect(snapshot.kinds, "thermometer-kind-survives-reload").toEqual(["thermometer"]);
            expect(snapshot.remainingOverlay, "deduction-survives-reload").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.rows.map(({ kind }) => kind), "thermometer-in-shared-log").toEqual([
                "thermometer",
            ]);
        }
    },
});
