import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";
import type { QuestionDraft } from "../src/utils/questionDraft";

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 0.25 } },
    { op: "openRadarPrompt" },
    { op: "pickRadarAt", at: { x: 600, y: 300 } },
    { op: "closePanel" },
    { op: "editClue", index: 0 },
    { op: "pickRadarAt", at: { x: 650, y: 200 } },
    { op: "setRadarRadius", preset: 3 },
    { op: "saveClueEdits" },
    { op: "editClue", index: 0 },
    { op: "pickRadarAt", at: { x: 650, y: 200 } },
    { op: "setRadarRadius", preset: 0.5 },
    { op: "cancelClueEdit" },
    { op: "openSettings" },
];

type WorldState = {
    draft: QuestionDraft | null;
    radius: number | null;
};

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-clue-edit-draft",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ draft: null, radius: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "editClue") {
            world.state.draft = world.snapshots.seeker.draft;
            world.state.radius = world.snapshots.seeker.radii[0] ?? null;
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 4) {
            expect(snapshot.draft?.kind, "a-draft-is-waiting").toEqual("radar");
        }
        if (step === 8) {
            expect(snapshot.radii, "editing-saves-the-clue").toEqual([3]);
            expect(snapshot.draft, "saving-an-edit-does-not-touch-the-draft").toEqual(state.draft);
        }
        if (step === 12) {
            expect(snapshot.radii, "cancelling-an-edit-leaves-the-clue").toEqual([3]);
            expect(snapshot.draft, "cancelling-an-edit-does-not-touch-the-draft").toEqual(
                state.draft
            );
        }
        if (step === 13) {
            expect(snapshot.settingsOpen, "settings-open").toEqual(true);
            expect(snapshot.zapperOffered, "zapper-is-retired").toEqual(false);
        }
    },
});
