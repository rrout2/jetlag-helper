import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    SECOND_RADAR_POINT,
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

type RadarBeforeEdit = {
    id: string;
    answer: string;
    center: { longitude: number; latitude: number } | null;
};

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 1 } },
    { op: "editRadarRadius", index: 0, miles: "2.5" },
    {
        op: "editRadarCenter",
        index: 0,
        at: SECOND_RADAR_POINT,
        pan: true,
    },
];

export default test<
    SeekerAction,
    RadarBeforeEdit,
    { seeker: typeof seeker }
>({
    id: "seeker-radar-edit",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ id: "", answer: "", center: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "editRadarRadius" || action.op === "editRadarCenter") {
            const snapshot = world.snapshots.seeker;
            world.state.id = snapshot.ids[action.index];
            world.state.answer = snapshot.answers[action.index];
            world.state.center = snapshot.centers[action.index] ?? null;
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: RadarBeforeEdit;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 1) {
            expect(snapshot.radii, "initial-radius").toEqual([1]);
            expect(snapshot.centers.length, "initial-center").toEqual(1);
            expect(snapshot.conflict, "radar-is-not-empty").toEqual(false);
            expect(snapshot.remainingOverlay, "radar-draws-area").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.radii, "radius-corrected").toEqual([2.5]);
            expect(snapshot.ids[0], "radius-keeps-id").toEqual(state.id);
            expect(snapshot.answers[0], "radius-keeps-answer").toEqual(state.answer);
            expect(snapshot.centers[0], "radius-keeps-center").toEqual(state.center);
            expect(snapshot.panel, "radius-editor-keeps-log").toEqual("clues");
            expect(snapshot.remainingOverlay, "radius-edit-redraws-area").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.radii, "center-edit-keeps-radius").toEqual([2.5]);
            expect(snapshot.ids[0], "center-keeps-id").toEqual(state.id);
            expect(snapshot.answers[0], "center-keeps-answer").toEqual(state.answer);
            expect(
                JSON.stringify(snapshot.centers[0]) !== JSON.stringify(state.center),
                "center-moved"
            ).toEqual(true);
            expect(snapshot.panel, "center-edit-reopens-log").toEqual("clues");
            expect(snapshot.conflict, "center-edit-is-not-empty").toEqual(false);
            expect(snapshot.remainingOverlay, "center-edit-redraws-area").toEqual(true);
        }
    },
});
