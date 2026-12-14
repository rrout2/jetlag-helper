import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    // Every question type enters through Ask and shares one clue log.
    { op: "askMatchingClue" },
    { op: "askThermometerClue" },
    { op: "openClues" },
    { op: "addRadar", answer: "keep", radius: { preset: 1 } },
    { op: "openClues" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-map-clues-log",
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
            expect(snapshot.clues, "matching-clue-saved").toEqual(1);
            expect(snapshot.kinds, "matching-kind").toEqual(["matching"]);
            expect(snapshot.answers, "matching-exclude").toEqual(["exclude"]);
            expect(snapshot.remainingOverlay, "matching-narrows-area").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.clues, "thermometer-clue-saved").toEqual(2);
            expect(snapshot.kinds, "both-kinds").toEqual(["matching", "thermometer"]);
            expect(snapshot.remainingOverlay, "thermometer-narrows-area").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.panel, "shared-log-open").toEqual("clues");
            expect(snapshot.rows.map(({ kind }) => kind), "shared-log-kinds").toEqual([
                "thermometer",
                "matching",
            ]);
            expect(snapshot.rows.map(({ answer }) => answer), "shared-log-answers").toEqual([
                "Exclude",
                "Exclude",
            ]);
        }
        if (step === 4) {
            expect(snapshot.kinds, "radar-joins-shared-log").toEqual([
                "matching",
                "thermometer",
                "radar",
            ]);
            expect(snapshot.remainingOverlay, "radar-narrows-area").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.rows.map(({ kind }) => kind), "all-three-kinds-newest-first").toEqual([
                "radar",
                "thermometer",
                "matching",
            ]);
            expect(snapshot.rows.map(({ answer }) => answer), "radar-uses-inside").toEqual([
                "Inside",
                "Exclude",
                "Exclude",
            ]);
        }
    },
});
