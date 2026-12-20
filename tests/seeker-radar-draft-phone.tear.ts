import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "phoneNav" },
    // GPS is denied: explain the fallback and keep every control reachable.
    { op: "mockLocation", mode: "denied" },
    { op: "openRadarPrompt" },
    { op: "phoneConfirmCrosshair", drag: { dx: 60, dy: 0 } },
    { op: "setRadarRadius", preset: 3 },
    { op: "collapsePanel" },
    { op: "reopenPanel" },
    { op: "closePanel" },
    { op: "reload" },
    { op: "openRadarPrompt" },
    { op: "resumeDraft" },
    // Re-pin on the phone by panning under the crosshair, not by tapping a point.
    { op: "phoneConfirmCrosshair", drag: { dx: -80, dy: 20 } },
    { op: "discardRadarDraft" },
];

type WorldState = {
    firstCenter: { longitude: number; latitude: number } | null;
};

function samePoint(
    a: { longitude: number; latitude: number } | null | undefined,
    b: { longitude: number; latitude: number } | null | undefined
): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-radar-draft-phone",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ firstCenter: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "setRadarRadius") {
            const draft = world.snapshots.seeker.draft;
            world.state.firstCenter = draft?.kind === "radar" ? draft.center : null;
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

        if (step === 2) {
            expect(snapshot.draft, "denied-gps-starts-without-draft").toEqual(null);
        }
        if (step === 3) {
            expect(snapshot.panel, "phone-radar-open").toEqual("radar");
            expect(snapshot.locationStatus, "denied-gps-explained").toEqual("denied");
            expect(snapshot.crosshair, "crosshair-not-shown-until-picking").toEqual(false);
            expect(snapshot.nav.reachable, "idle-nav-steps-aside-while-asking")
                .toEqual(false);
            expect(draftCenter, "no-center-without-gps-or-pick").toEqual(null);
        }
        if (step === 4) {
            expect(draftCenter !== null, "crosshair-confirms-center").toEqual(true);
            expect(snapshot.crosshair, "crosshair-hidden-after-confirm").toEqual(false);
            expect(snapshot.confirmCrosshair, "confirm-hidden-after-confirm").toEqual(false);
            expect(snapshot.pinVisible, "confirmed-pin-clear-of-sheet").toEqual(true);
            expect(
                (snapshot.panelRect?.top ?? 0) > snapshot.viewport.height / 4,
                "map-visible-above-sheet"
            ).toEqual(true);
        }
        if (step === 5) {
            expect(draftRadius, "phone-preset-radius-saved").toEqual("3");
            expect(samePoint(draftCenter, state.firstCenter), "radius-keeps-crosshair-center")
                .toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.panelCollapsed, "phone-sheet-collapses").toEqual(true);
            expect(samePoint(draftCenter, state.firstCenter), "collapse-keeps-draft").toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.panelCollapsed, "phone-sheet-reopens").toEqual(false);
            expect(draftRadius, "reopen-keeps-radius").toEqual("3");
        }
        if (step === 8) {
            expect(snapshot.panel, "phone-panel-closed").toEqual(null);
            expect(samePoint(draftCenter, state.firstCenter), "close-keeps-draft").toEqual(true);
        }
        if (step === 9) {
            expect(samePoint(draftCenter, state.firstCenter), "reload-keeps-draft").toEqual(true);
            expect(draftRadius, "reload-keeps-radius").toEqual("3");
        }
        if (step === 10) {
            expect(snapshot.draftPrompt, "phone-offers-resume").toEqual(true);
        }
        if (step === 11) {
            expect(snapshot.panel, "phone-resumes-radar").toEqual("radar");
            expect(samePoint(draftCenter, state.firstCenter), "resume-keeps-center").toEqual(true);
            expect(snapshot.pinVisible, "resumed-pin-visible").toEqual(true);
            expect(
                (snapshot.panelRect?.top ?? 0) > snapshot.viewport.height / 4,
                "resumed-map-visible"
            ).toEqual(true);
        }
        if (step === 12) {
            expect(draftCenter !== null, "crosshair-repins-center").toEqual(true);
            expect(samePoint(draftCenter, state.firstCenter), "re-pin-moves-center").toEqual(false);
            expect(draftRadius, "re-pin-keeps-radius").toEqual("3");
        }
        if (step === 13) {
            expect(snapshot.panel, "phone-discard-closes").toEqual(null);
            expect(snapshot.draft, "phone-discard-clears-draft").toEqual(null);
        }
    },
});
