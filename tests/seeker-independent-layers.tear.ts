import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const THEATERS = MapStatus.THEATERS;
const MOUNTAINS = MapStatus.MOUNTAINS;
const HOSPITALS = MapStatus.HOSPITALS;
const LIBRARIES = MapStatus.LIBRARIES;

const ACTIONS: SeekerAction[] = [
    { op: "noop" },
    { op: "openLayers" },
    { op: "toggleLandmark", category: THEATERS },
    { op: "toggleLandmark", category: LIBRARIES },
    { op: "toggleLayersOverlay" },
    { op: "toggleClueBoundaries" },
    { op: "reload" },
    { op: "askMatchingCategory", category: HOSPITALS },
    { op: "answerLandmark", category: HOSPITALS },
    { op: "clearLandmarks" },
    { op: "askMatchingCategory", category: MOUNTAINS },
    { op: "reload" },
];

function colors(snapshot: SeekerSnapshot, layer: number): string[] {
    return snapshot.markerColors
        .filter((marker) => marker.layer === layer)
        .map((marker) => marker.color);
}

export default test<SeekerAction, { remaining: string | null }, { seeker: typeof seeker }>({
    id: "seeker-independent-layers",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ remaining: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act({ hosts, state, snapshots }, action) {
        if (action.op === "clearLandmarks") {
            state.remaining = snapshots.seeker.remainingText;
        }
        hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: { remaining: string | null };
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 1) {
            expect(snapshot.landmarkLayers, "no-chosen-layers").toEqual([]);
            expect(snapshot.visibleLayers, "nothing-painted-yet").toEqual([]);
            expect(snapshot.clueBoundariesVisible, "boundaries-default-on").toEqual(true);
            expect(snapshot.overlayVisible, "area-overlay-default-on").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.panel, "layers-controls-open").toEqual("settings");
            expect(snapshot.remainingText?.startsWith("100%"), "whole-city-visible").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.landmarkLayers, "one-category-saved").toEqual([THEATERS]);
            expect(snapshot.visibleLayers, "one-category-painted").toEqual([THEATERS]);
            expect(colors(snapshot, THEATERS).length > 0, "theater-markers-painted").toEqual(true);
            expect(snapshot.clueBoundariesDrawn, "clue-boundaries-painted").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.landmarkLayers, "second-category-added").toEqual([THEATERS, LIBRARIES]);
            expect(snapshot.visibleLayers, "both-categories-painted").toEqual([THEATERS, LIBRARIES]);
            expect(colors(snapshot, THEATERS).length > 0, "theaters-still-painted").toEqual(true);
            expect(colors(snapshot, LIBRARIES).length > 0, "libraries-painted").toEqual(true);
            expect(
                colors(snapshot, THEATERS)[0] !== colors(snapshot, LIBRARIES)[0],
                "categories-have-distinct-colors"
            ).toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.overlayVisible, "overlay-hidden-independently").toEqual(false);
            expect(snapshot.remainingText?.startsWith("100%"), "percentage-persists-hidden").toEqual(true);
            expect(colors(snapshot, THEATERS).length > 0, "overlay-does-not-hide-markers").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.clueBoundariesVisible, "boundaries-hidden-independently").toEqual(false);
            expect(snapshot.clueBoundariesDrawn, "hidden-boundaries-not-painted").toEqual(false);
            expect(snapshot.visibleLayers, "boundary-toggle-keeps-layers").toEqual([THEATERS, LIBRARIES]);
            expect(snapshot.overlayVisible, "boundary-toggle-keeps-overlay-off").toEqual(false);
        }
        if (step === 7) {
            expect(snapshot.landmarkLayers, "chosen-layers-survive-reload").toEqual([THEATERS, LIBRARIES]);
            expect(snapshot.visibleLayers, "markers-survive-reload").toEqual([THEATERS, LIBRARIES]);
            expect(snapshot.overlayVisible, "overlay-choice-survives-reload").toEqual(false);
            expect(snapshot.clueBoundariesVisible, "boundary-choice-survives-reload").toEqual(false);
        }
        if (step === 8) {
            expect(snapshot.panel, "matching-question-open").toEqual("matching");
            expect(snapshot.visibleLayers, "question-layer-joins-saved-choices")
                .toEqual([THEATERS, HOSPITALS, LIBRARIES]);
            expect(snapshot.landmarkLayers, "question-layer-is-not-a-preference")
                .toEqual([THEATERS, LIBRARIES]);
        }
        if (step === 9) {
            expect(snapshot.answers, "question-recorded").toEqual(["exclude"]);
            expect(snapshot.visibleLayers, "chosen-layers-return-after-question")
                .toEqual([THEATERS, LIBRARIES]);
            expect(snapshot.landmarkLayers, "question-layer-not-persisted")
                .toEqual([THEATERS, LIBRARIES]);
            expect(snapshot.remainingText?.startsWith("100%"), "answer-narrows-the-area").toEqual(false);
        }
        if (step === 10) {
            expect(snapshot.landmarkLayers, "clear-removes-only-landmarks").toEqual([]);
            expect(snapshot.visibleLayers, "clear-unpaints-landmarks").toEqual([]);
            expect(snapshot.overlayVisible, "clear-keeps-overlay-choice").toEqual(false);
            expect(snapshot.clueBoundariesVisible, "clear-keeps-boundary-choice").toEqual(false);
            expect(snapshot.remainingText, "clear-keeps-deductions").toEqual(state.remaining);
        }
        if (step === 11) {
            expect(snapshot.visibleLayers, "new-question-paints-only-its-layer").toEqual([MOUNTAINS]);
            expect(snapshot.landmarkLayers, "cleared-choices-not-resurrected").toEqual([]);
        }
        if (step === 12) {
            expect(snapshot.landmarkLayers, "temporary-layer-not-promoted").toEqual([]);
            expect(snapshot.visibleLayers, "no-temporary-markers-after-reload").toEqual([]);
            expect(snapshot.panel, "reload-closes-question").toEqual(null);
        }
    },
});
