import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "askMatchingClue" },
    { op: "editClue", index: 0 },
    { op: "askMatchingCategory", category: MapStatus.LIBRARIES },
    { op: "saveClueEdits" },
    { op: "editClue", index: 0 },
    { op: "askMatchingCategory", category: MapStatus.HOSPITALS },
    { op: "cancelClueEdit" },
    { op: "askThermometerClue" },
    { op: "editClue", index: 0 },
    { op: "editThermometerTarget", preset: 2 },
    { op: "saveClueEdits" },
    { op: "editClue", index: 0 },
    { op: "editThermometerTarget", preset: 0.5 },
    { op: "cancelClueEdit" },
    { op: "reload" },
];

type WorldState = {
    matchingId: string | null;
    matchingAnsweredAt: string | undefined;
    matchingCategory: number | null;
    thermometerId: string | null;
    thermometerAnsweredAt: string | undefined;
};

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-clue-edit-types",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({
        matchingId: null,
        matchingAnsweredAt: undefined,
        matchingCategory: null,
        thermometerId: null,
        thermometerAnsweredAt: undefined,
    }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        const snapshot = world.snapshots.seeker;
        if (action.op === "editClue" && snapshot.clues === 1) {
            world.state.matchingId = snapshot.ids[0] ?? null;
            world.state.matchingAnsweredAt = snapshot.answeredAt[0];
            world.state.matchingCategory = snapshot.matchingMetadata[0]?.category ?? null;
        }
        if (action.op === "editClue" && snapshot.clues === 2) {
            world.state.thermometerId = snapshot.ids[1] ?? null;
            world.state.thermometerAnsweredAt = snapshot.answeredAt[1];
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 1) {
            expect(snapshot.clues, "matching-clue-created").toEqual(1);
            expect(snapshot.matchingMetadata[0] !== null, "matching-keeps-metadata").toEqual(true);
            expect(snapshot.matchingMetadata[0]?.category, "matching-initial-category").toEqual(
                MapStatus.THEATERS
            );
        }
        if (step === 4) {
            expect(snapshot.panel, "matching-save-returns-to-history").toEqual("clues");
            expect(snapshot.clues, "matching-save-does-not-duplicate").toEqual(1);
            expect(snapshot.ids[0], "matching-save-keeps-the-id").toEqual(state.matchingId);
            expect(snapshot.answeredAt[0], "matching-save-keeps-answer-order").toEqual(
                state.matchingAnsweredAt
            );
            expect(snapshot.matchingMetadata[0]?.category, "matching-category-corrected").toEqual(
                MapStatus.LIBRARIES
            );
            expect(
                snapshot.matchingMetadata[0]?.category !== state.matchingCategory,
                "matching-category-really-changed"
            ).toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.panel, "matching-cancel-returns-to-history").toEqual("clues");
            expect(snapshot.clues, "matching-cancel-does-not-duplicate").toEqual(1);
            expect(snapshot.matchingMetadata[0]?.category, "matching-cancel-keeps-original").toEqual(
                MapStatus.LIBRARIES
            );
            expect(snapshot.ids[0], "matching-cancel-keeps-the-id").toEqual(state.matchingId);
        }
        if (step === 8) {
            expect(snapshot.clues, "thermometer-clue-created").toEqual(2);
            expect(
                snapshot.thermometerMetadata[1] !== null,
                "thermometer-keeps-endpoints-and-target"
            ).toEqual(true);
        }
        if (step === 11) {
            expect(snapshot.panel, "thermometer-save-returns-to-history").toEqual("clues");
            expect(snapshot.clues, "thermometer-save-does-not-duplicate").toEqual(2);
            expect(snapshot.ids[1], "thermometer-save-keeps-the-id").toEqual(state.thermometerId);
            expect(snapshot.answeredAt[1], "thermometer-save-keeps-answer-order").toEqual(
                state.thermometerAnsweredAt
            );
            expect(snapshot.thermometerMetadata[1]?.target, "thermometer-target-corrected").toEqual(2);
        }
        if (step === 14) {
            expect(snapshot.panel, "thermometer-cancel-returns-to-history").toEqual("clues");
            expect(snapshot.clues, "thermometer-cancel-does-not-duplicate").toEqual(2);
            expect(snapshot.thermometerMetadata[1]?.target, "thermometer-cancel-keeps-original")
                .toEqual(2);
            expect(snapshot.ids[1], "thermometer-cancel-keeps-the-id").toEqual(state.thermometerId);
        }
        if (step === 15) {
            expect(snapshot.clues, "edited-clues-survive-reload").toEqual(2);
            expect(snapshot.matchingMetadata[0]?.category, "matching-correction-persists").toEqual(
                MapStatus.LIBRARIES
            );
            expect(snapshot.thermometerMetadata[1]?.target, "thermometer-correction-persists")
                .toEqual(2);
            expect(snapshot.ids, "both-edits-keep-their-identities").toEqual([
                state.matchingId,
                state.thermometerId,
            ]);
        }
    },
});
