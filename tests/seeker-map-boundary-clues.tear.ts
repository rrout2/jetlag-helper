import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "askMatchingClue" },
    { op: "clickClueBoundary", index: 0 },
    { op: "askThermometerClue" },
    { op: "clickClueBoundary", index: 1 },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-map-boundary-clues",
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
            expect(snapshot.panel, "matching-boundary-opens-history").toEqual("clues");
            expect(snapshot.inspectedClue, "matching-boundary-selects-its-clue").toEqual(
                snapshot.ids[0]
            );
            expect(snapshot.rows[0]?.expanded, "matching-boundary-opens-details").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.clues, "thermometer-clue-added").toEqual(2);
        }
        if (step === 4) {
            expect(snapshot.panel, "thermometer-boundary-opens-history").toEqual("clues");
            expect(snapshot.inspectedClue, "thermometer-boundary-selects-its-clue").toEqual(
                snapshot.ids[1]
            );
            expect(snapshot.rows[0]?.expanded, "thermometer-boundary-opens-details").toEqual(true);
        }
    },
});
