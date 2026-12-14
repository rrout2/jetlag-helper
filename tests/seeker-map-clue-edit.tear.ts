import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    SECOND_RADAR_POINT,
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 0.25 } },
    { op: "clickClueBoundary", index: 0 },
    { op: "editClue", index: 0 },
    { op: "pickRadarAt", at: { x: 650, y: 200 } },
    { op: "setRadarRadius", preset: 3 },
    { op: "saveClueEdits" },
    {
        op: "addRadar",
        answer: "exclude",
        radius: { preset: 1 },
        at: SECOND_RADAR_POINT,
    },
    { op: "editClue", index: 1 },
    { op: "pickRadarAt", at: { x: 650, y: 200 } },
    { op: "setRadarRadius", preset: 0.5 },
    { op: "cancelClueEdit" },
    { op: "editClue", index: 1 },
    { op: "pickRadarAt", at: { x: 650, y: 200 } },
    { op: "setRadarRadius", preset: 0.5 },
    { op: "saveClueEdits" },
    { op: "reload" },
];

type WorldState = {
    id: string | null;
    answeredAt: string | undefined;
    remainingBefore: string | null;
    secondImpactBefore: string | null;
};

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-map-clue-edit",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({
        id: null,
        answeredAt: undefined,
        remainingBefore: null,
        secondImpactBefore: null,
    }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "clickClueBoundary") {
            world.state.id = world.snapshots.seeker.ids[0] ?? null;
            world.state.answeredAt = world.snapshots.seeker.answeredAt[0];
        }
        if (action.op === "addRadar" && world.snapshots.seeker.clues === 1) {
            world.state.remainingBefore = world.snapshots.seeker.remainingText;
            world.state.secondImpactBefore = world.snapshots.seeker.rows[0]?.impact ?? null;
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 1) {
            expect(snapshot.clues, "initial-radar-recorded").toEqual(1);
        }
        if (step === 2) {
            expect(snapshot.panel, "boundary-opens-the-shared-log").toEqual("clues");
            expect(snapshot.inspectedClue, "boundary-selects-its-clue").toEqual(snapshot.ids[0]);
            expect(snapshot.rows[0]?.expanded, "boundary-opens-the-same-details").toEqual(true);
            expect(snapshot.rows[0]?.details !== null, "details-are-visible").toEqual(true);
            expect(snapshot.clues, "selecting-a-boundary-records-nothing").toEqual(1);
        }
        if (step === 3) {
            expect(snapshot.panel, "edit-opens-the-question").toEqual("radar");
        }
        if (step === 6) {
            expect(snapshot.panel, "radar-save-returns-to-history").toEqual("clues");
            expect(snapshot.clues, "radar-save-does-not-duplicate").toEqual(1);
            expect(snapshot.ids[0], "radar-save-keeps-the-id").toEqual(state.id);
            expect(snapshot.answeredAt[0], "radar-save-keeps-answer-order").toEqual(
                state.answeredAt
            );
            expect(snapshot.radii, "radar-radius-corrected").toEqual([3]);
        }
        if (step === 7) {
            expect(snapshot.clues, "second-answer-recorded").toEqual(2);
        }
        if (step === 11) {
            expect(snapshot.panel, "cancel-edit-returns-to-history").toEqual("clues");
            expect(snapshot.radii, "cancel-leaves-the-original-radius").toEqual([3, 1]);
            expect(snapshot.ids[0], "cancel-keeps-the-id").toEqual(state.id);
            expect(snapshot.answeredAt[0], "cancel-keeps-answer-order").toEqual(
                state.answeredAt
            );
        }
        if (step === 15) {
            expect(snapshot.clues, "correction-does-not-remove-anything").toEqual(2);
            expect(snapshot.ids[0], "correction-keeps-the-id").toEqual(state.id);
            expect(snapshot.answeredAt[0], "correction-keeps-answer-order").toEqual(
                state.answeredAt
            );
            expect(snapshot.radii, "correction-saves-in-place").toEqual([0.5, 1]);
            expect(
                snapshot.remainingText !== state.remainingBefore,
                "correction-recomputes-the-territory"
            ).toEqual(true);
            expect(
                snapshot.rows[0].impact !== state.secondImpactBefore,
                "correction-recomputes-later-impacts"
            ).toEqual(true);
        }
        if (step === 16) {
            expect(snapshot.radii, "corrected-radius-survives-reload").toEqual([0.5, 1]);
            expect(snapshot.ids[0], "corrected-id-survives-reload").toEqual(state.id);
            expect(snapshot.answeredAt[0], "answer-order-survives-reload").toEqual(
                state.answeredAt
            );
        }
    },
});
