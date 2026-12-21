import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    // A location is available when the question opens: capture it once.
    { op: "mockLocation", mode: "fixed" },
    { op: "openRadarPrompt" },
    { op: "setRadarRadius", preset: 0.5 },
    { op: "collapsePanel" },
    { op: "reopenPanel" },
    { op: "openClues" },
    { op: "openLayers" },
    { op: "closePanel" },
    { op: "reload" },
    // Reloading keeps the draft, and asking Radar offers resume or replace.
    { op: "openRadarPrompt" },
    { op: "resumeDraft" },
    // A later GPS fix never moves the captured center.
    {
        op: "moveLocation",
        at: { latitude: 37.7849, longitude: -122.4094 },
    },
    // A manual point wins, and later fixes never move it either.
    { op: "pickRadarAt" },
    {
        op: "moveLocation",
        at: { latitude: 37.7649, longitude: -122.4294 },
    },
    { op: "reload" },
    { op: "openRadarPrompt" },
    { op: "resumeDraft" },
    { op: "openAsk" },
    { op: "discardSavedDraft" },
    // Replace the old question with a fresh one, then discard explicitly.
    { op: "openRadarPrompt" },
    { op: "discardRadarDraft" },
];

type WorldState = {
    capturedCenter: { longitude: number; latitude: number } | null;
    manualCenter: { longitude: number; latitude: number } | null;
};

const LOCATION_A = { longitude: -122.4194, latitude: 37.7749 };

function samePoint(
    a: { longitude: number; latitude: number } | null | undefined,
    b: { longitude: number; latitude: number } | null | undefined
): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-radar-draft",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ capturedCenter: null, manualCenter: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        const draft = world.snapshots.seeker.draft;
        const previousCenter = draft?.kind === "radar" ? draft.center : null;
        if (action.op === "setRadarRadius") {
            world.state.capturedCenter = previousCenter;
        }
        if (action.op === "moveLocation" && action.at.latitude === 37.7649) {
            world.state.manualCenter = previousCenter;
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
            expect(snapshot.draft, "no-draft-before-asking").toEqual(null);
            expect(snapshot.clues, "draft-is-not-a-clue").toEqual(0);
        }
        if (step === 2) {
            expect(snapshot.panel, "radar-opens").toEqual("radar");
            expect(draftCenter !== null, "available-location-captured").toEqual(true);
            expect(draftRadius, "default-radius-saved").toEqual("1");
            expect(snapshot.locationStatus, "capture-reports-available").toEqual("available");
            expect(snapshot.clues, "draft-does-not-constrain-search").toEqual(0);
            expect(snapshot.activeClues, "no-active-clues-yet").toEqual(0);
            expect(snapshot.remainingText?.startsWith("100%"), "search-still-whole-city")
                .toEqual(true);
            expect(samePoint(draftCenter, LOCATION_A), "captured-exact-fix").toEqual(true);
        }
        if (step === 3) {
            expect(draftRadius, "radius-saved-in-draft").toEqual("0.5");
            expect(samePoint(draftCenter, state.capturedCenter), "center-survives-radius-change")
                .toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.panelCollapsed, "panel-collapsed").toEqual(true);
            expect(samePoint(draftCenter, state.capturedCenter), "collapse-keeps-draft").toEqual(true);
            expect(snapshot.clues, "collapse-adds-no-clue").toEqual(0);
        }
        if (step === 5) {
            expect(snapshot.panelCollapsed, "panel-reopened").toEqual(false);
            expect(draftRadius, "reopen-keeps-radius").toEqual("0.5");
            expect(samePoint(draftCenter, state.capturedCenter), "reopen-keeps-center").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.panel, "clues-open").toEqual("clues");
            expect(draftRadius, "clues-keep-draft").toEqual("0.5");
            expect(snapshot.clues, "clues-stay-empty").toEqual(0);
            expect(snapshot.activeClues, "draft-still-inactive").toEqual(0);
        }
        if (step === 7) {
            expect(snapshot.panel, "layers-open").toEqual("settings");
            expect(draftRadius, "layers-keep-draft").toEqual("0.5");
        }
        if (step === 8) {
            expect(snapshot.panel, "panel-closed").toEqual(null);
            expect(draftRadius, "closing-keeps-draft").toEqual("0.5");
            expect(samePoint(draftCenter, state.capturedCenter), "closing-keeps-center").toEqual(true);
        }
        if (step === 9) {
            expect(draftRadius, "reload-keeps-draft").toEqual("0.5");
            expect(samePoint(draftCenter, state.capturedCenter), "reload-keeps-center").toEqual(true);
            expect(snapshot.clues, "reload-does-not-answer").toEqual(0);
        }
        if (step === 10) {
            expect(snapshot.panel, "picker-open-before-resume").toEqual("ask");
            expect(snapshot.draftPrompt, "replacement-offers-resume").toEqual(true);
            expect(snapshot.draftBanner, "prompt-replaces-banner").toEqual(false);
            expect(draftRadius, "prompt-leaves-draft-alone").toEqual("0.5");
        }
        if (step === 11) {
            expect(snapshot.panel, "resume-reopens-radar").toEqual("radar");
            expect(draftRadius, "resume-keeps-radius").toEqual("0.5");
            expect(samePoint(draftCenter, state.capturedCenter), "resume-keeps-center").toEqual(true);
            expect(snapshot.draftPrompt, "prompt-closed").toEqual(false);
        }
        if (step === 12) {
            expect(samePoint(draftCenter, state.capturedCenter), "later-fix-does-not-move-center")
                .toEqual(true);
        }
        if (step === 13) {
            expect(draftCenter !== null, "manual-center-pinned").toEqual(true);
            expect(samePoint(draftCenter, state.capturedCenter), "manual-center-is-new").toEqual(false);
            expect(draftRadius, "manual-pin-keeps-radius").toEqual("0.5");
        }
        if (step === 14) {
            expect(samePoint(draftCenter, state.manualCenter), "manual-center-beats-later-fix")
                .toEqual(true);
        }
        if (step === 15) {
            expect(samePoint(draftCenter, state.manualCenter), "manual-center-survives-reload")
                .toEqual(true);
            expect(draftRadius, "manual-radius-survives-reload").toEqual("0.5");
        }
        if (step === 16) {
            expect(snapshot.draftPrompt, "reload-still-offers-resume").toEqual(true);
        }
        if (step === 17) {
            expect(snapshot.panel, "resume-after-reload").toEqual("radar");
            expect(samePoint(draftCenter, state.manualCenter), "resumed-manual-center").toEqual(true);
        }
        if (step === 18) {
            expect(snapshot.panel, "ask-open").toEqual("ask");
            expect(snapshot.draftBanner, "ask-shows-saved-draft").toEqual(true);
            expect(snapshot.draftPrompt, "banner-is-not-a-prompt").toEqual(false);
        }
        if (step === 19) {
            expect(snapshot.draft, "banner-discard-clears-draft").toEqual(null);
            expect(snapshot.draftBanner, "banner-gone").toEqual(false);
            expect(snapshot.clues, "discard-records-nothing").toEqual(0);
        }
        if (step === 20) {
            expect(snapshot.panel, "fresh-radar-opens").toEqual("radar");
            expect(draftRadius, "fresh-question-default-radius").toEqual("1");
            expect(samePoint(draftCenter, state.manualCenter), "fresh-question-drops-old-center")
                .toEqual(false);
        }
        if (step === 21) {
            expect(snapshot.panel, "explicit-discard-closes").toEqual(null);
            expect(snapshot.draft, "explicit-discard-clears-draft").toEqual(null);
            expect(snapshot.clues, "explicit-discard-records-nothing").toEqual(0);
        }
    },
});
