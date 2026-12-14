import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "askMatchingClue" },
    { op: "openClues" },
    { op: "askThermometerClue" },
    { op: "openClues" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-ask-questions",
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
            expect(snapshot.kinds, "ask-matching-records-clue").toEqual(["matching"]);
            expect(snapshot.answers, "matching-answer").toEqual(["exclude"]);
            expect(snapshot.landmarkLayers, "question-category-is-temporary").toEqual([]);
            expect(snapshot.remainingOverlay, "matching-narrows-area").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.panel, "log-after-matching").toEqual("clues");
            expect(snapshot.rows.map(({ kind }) => kind), "matching-in-log").toEqual([
                "matching",
            ]);
        }
        if (step === 3) {
            expect(snapshot.kinds, "ask-thermometer-records-clue").toEqual([
                "matching",
                "thermometer",
            ]);
            expect(snapshot.answers, "thermometer-answer").toEqual(["exclude", "exclude"]);
            expect(snapshot.thermometers, "manual-thermometer-does-not-need-a-settings-pair").toEqual(0);
            expect(snapshot.remainingOverlay, "thermometer-narrows-area").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.panel, "log-after-thermometer").toEqual("clues");
            expect(snapshot.rows.map(({ kind }) => kind), "both-questions-in-log").toEqual([
                "thermometer",
                "matching",
            ]);
        }
    },
});
