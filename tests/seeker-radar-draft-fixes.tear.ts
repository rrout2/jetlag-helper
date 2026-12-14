import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "mockLocation", mode: "delayed" },
    { op: "openRadarPrompt" },
    // Place a manual center while the delayed fix is still pending.
    { op: "pickRadarAt" },
    { op: "resolveLocation" },
    {
        op: "moveLocation",
        at: { latitude: 37.7849, longitude: -122.4094 },
    },
    { op: "setRadarRadius", custom: "3" },
    { op: "closePanel" },
    { op: "reload" },
    { op: "openRadarPrompt" },
    { op: "resumeDraft" },
    { op: "discardRadarDraft" },
];

type WorldState = {
    manualCenter: { longitude: number; latitude: number } | null;
};

function samePoint(
    a: { longitude: number; latitude: number } | null | undefined,
    b: { longitude: number; latitude: number } | null | undefined
): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-radar-draft-fixes",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ manualCenter: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "resolveLocation") {
            const draft = world.snapshots.seeker.draft;
            world.state.manualCenter = draft?.kind === "radar" ? draft.center : null;
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        const draftCenter = snapshot.draft?.kind === "radar" ? snapshot.draft.center : null;
        const draftRadius = snapshot.draft?.kind === "radar" ? snapshot.draft.radius : null;

        if (step === 1) {
            expect(snapshot.draft, "no-draft-yet").toEqual(null);
        }
        if (step === 2) {
            expect(snapshot.panel, "radar-open").toEqual("radar");
            expect(snapshot.locationStatus, "waiting-for-delayed-fix").toEqual("locating");
            expect(draftCenter, "no-center-until-fix-or-pick").toEqual(null);
            expect(snapshot.clues, "pending-draft-not-a-clue").toEqual(0);
        }
        if (step === 3) {
            expect(draftCenter !== null, "manual-point-saved").toEqual(true);
            expect(snapshot.locationStatus, "manual-point-ends-wait").toEqual("available");
        }
        if (step === 4) {
            expect(samePoint(draftCenter, state.manualCenter), "delayed-fix-cannot-overwrite-manual")
                .toEqual(true);
        }
        if (step === 5) {
            expect(samePoint(draftCenter, state.manualCenter), "moving-fix-cannot-overwrite-manual")
                .toEqual(true);
        }
        if (step === 6) {
            expect(samePoint(draftCenter, state.manualCenter), "custom-radius-keeps-center")
                .toEqual(true);
            expect(draftRadius, "custom-radius-saved").toEqual("3");
        }
        if (step === 7) {
            expect(snapshot.panel, "closed").toEqual(null);
            expect(samePoint(draftCenter, state.manualCenter), "closing-keeps-center").toEqual(true);
        }
        if (step === 8) {
            expect(samePoint(draftCenter, state.manualCenter), "reload-keeps-center").toEqual(true);
            expect(draftRadius, "reload-keeps-radius").toEqual("3");
        }
        if (step === 9) {
            expect(snapshot.draftPrompt, "reload-offers-resume").toEqual(true);
        }
        if (step === 10) {
            expect(snapshot.panel, "resumed-radar").toEqual("radar");
            expect(samePoint(draftCenter, state.manualCenter), "resume-keeps-center").toEqual(true);
            expect(draftRadius, "resume-keeps-radius").toEqual("3");
        }
        if (step === 11) {
            expect(snapshot.panel, "discarded-closes").toEqual(null);
            expect(snapshot.draft, "discarded-clears").toEqual(null);
        }
    },
});
