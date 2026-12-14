import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    SECOND_RADAR_POINT,
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 1 } },
    {
        op: "addRadar",
        answer: "exclude",
        radius: { custom: "2.5" },
        at: SECOND_RADAR_POINT,
    },
    { op: "openClues" },
    { op: "reload" },
    { op: "openClues" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-radar-log",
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
            expect(snapshot.clues, "one-radar-saved").toEqual(1);
            expect(snapshot.kinds, "radar-kind").toEqual(["radar"]);
            expect(snapshot.answers, "inside-keep").toEqual(["keep"]);
            expect(snapshot.conflict, "inside-is-not-empty").toEqual(false);
            expect(snapshot.remainingOverlay, "inside-draws-remaining-area").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.clues, "two-radars-saved").toEqual(2);
            expect(snapshot.answers, "custom-outside-exclude").toEqual(["keep", "exclude"]);
            expect(snapshot.activeClues, "both-radars-active").toEqual(2);
            expect(snapshot.labels, "radar-labels").toEqual(["Radar", "Radar"]);
            expect(new Set(snapshot.ids).size, "unique-clue-ids").toEqual(2);
        }
        if (step === 3) {
            expect(snapshot.panel, "clue-log-open").toEqual("clues");
            expect(snapshot.rows.map(({ answer }) => answer), "log-shows-answers").toEqual([
                "Outside",
                "Inside",
            ]);
            expect(snapshot.rows.map(({ kind }) => kind), "log-shows-kinds").toEqual([
                "radar",
                "radar",
            ]);
        }
        if (step === 4) {
            expect(snapshot.savedVersion, "v2-storage").toEqual(2);
            expect(snapshot.clues, "radars-persist").toEqual(2);
            expect(snapshot.kinds, "kinds-persist").toEqual(["radar", "radar"]);
            expect(snapshot.answers, "answers-persist").toEqual(["keep", "exclude"]);
            expect(snapshot.enabled, "enabled-persists").toEqual([true, true]);
            expect(snapshot.ids.every(Boolean), "ids-persist").toEqual(true);
            expect(snapshot.remainingOverlay, "remaining-area-restored").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.panel, "log-reopens-after-reload").toEqual("clues");
            expect(snapshot.rows.map(({ answer }) => answer), "answers-after-reload").toEqual([
                "Outside",
                "Inside",
            ]);
        }
    },
});
