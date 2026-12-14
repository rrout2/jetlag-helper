import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    manualThermometer,
    type ManualThermometerAction,
    type ManualThermometerSnapshot,
} from "./thermometerManualHost";

const ACTIONS: ManualThermometerAction[] = [
    { op: "phone" },
    // No GPS at all: both endpoints are placed by crosshair.
    { op: "mockLocation", mode: "denied" },
    { op: "openThermometer" },
    { op: "phoneBeginPlace", endpoint: "start" },
    { op: "phoneConfirm", endpoint: "start" },
    { op: "phoneBeginPlace", endpoint: "finish" },
    { op: "phoneConfirm", endpoint: "finish", drag: { dx: -100, dy: 40 } },
    // Collapsing the sheet keeps the walk and the map usable.
    { op: "collapse" },
    { op: "reopen" },
    { op: "selectPreview", answer: "keep" },
    { op: "answer", answer: "keep" },
    { op: "undo" },
];

type WorldState = {
    start: { longitude: number; latitude: number } | null;
    preview: { keep: number | null; exclude: number | null } | null;
};

function roughly(a: number | null, b: number | null, tolerance = 1.1): boolean {
    return a !== null && b !== null && Math.abs(a - b) <= tolerance;
}

function draftOf(snapshot: ManualThermometerSnapshot) {
    return snapshot.draft?.kind === "thermometer" ? snapshot.draft : null;
}

export default test<
    ManualThermometerAction,
    WorldState,
    { manualThermometer: typeof manualThermometer }
>({
    id: "seeker-thermometer-manual-phone",
    maxSteps: ACTIONS.length,
    hosts: { manualThermometer },
    state: () => ({ start: null, preview: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "phoneBeginPlace" && action.endpoint === "finish") {
            // The snapshot is the confirmed start before the finish pick begins.
            const draft = draftOf(world.snapshots.manualThermometer);
            world.state.start = draft?.start ?? null;
        }
        if (action.op === "answer") {
            world.state.preview = world.snapshots.manualThermometer.preview;
        }
        world.hosts.manualThermometer.send(action);
    },
    check({ step, state, snapshots: { manualThermometer: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { manualThermometer: ManualThermometerSnapshot };
    }) {
        const draft = draftOf(snapshot);
        const mapVisible = (snapshot.panelRect?.top ?? 0) > snapshot.viewport.height / 4;

        if (step === 3) {
            expect(snapshot.panel, "phone-thermometer-opens").toEqual("thermometer");
            expect(snapshot.startPinned, "no-gps-start-yet").toEqual(false);
            expect(snapshot.answerDisabled, "phone-walk-starts-incomplete").toEqual(true);
            expect(mapVisible, "phone-map-stays-visible").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.crosshair, "phone-crosshair-for-start").toEqual(true);
            expect(snapshot.confirmCrosshair, "phone-can-confirm-start").toEqual(true);
            expect(snapshot.startPinned, "start-not-placed-before-confirm").toEqual(false);
        }
        if (step === 5) {
            expect(snapshot.startPinned, "crosshair-confirms-start").toEqual(true);
            expect(snapshot.crosshair, "start-crosshair-hidden").toEqual(false);
            expect(snapshot.confirmCrosshair, "start-confirm-hidden").toEqual(false);
            expect(draft?.start !== null, "start-saved-in-draft").toEqual(true);
            expect(mapVisible, "phone-map-visible-after-start").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.crosshair, "phone-crosshair-for-finish").toEqual(true);
            expect(snapshot.confirmCrosshair, "phone-can-confirm-finish").toEqual(true);
            expect(snapshot.finishPinned, "finish-not-placed-before-confirm").toEqual(false);
        }
        if (step === 7) {
            expect(snapshot.finishPinned, "crosshair-confirms-finish").toEqual(true);
            expect(snapshot.crosshair, "finish-crosshair-hidden").toEqual(false);
            expect(snapshot.divider, "phone-shows-the-dividing-line").toEqual(true);
            expect(snapshot.preview?.keep !== null, "phone-hotter-preview").toEqual(true);
            expect(snapshot.preview?.exclude !== null, "phone-colder-preview").toEqual(true);
            expect(snapshot.answerDisabled, "phone-walk-can-be-answered").toEqual(false);
            expect(
                JSON.stringify(draft?.start) !== JSON.stringify(draft?.finish),
                "panning-moves-the-finish-away-from-the-start"
            ).toEqual(true);
            expect(
                JSON.stringify(state.start),
                "panning-does-not-move-the-fixed-start"
            ).toEqual(JSON.stringify(draft?.start));
        }
        if (step === 8) {
            expect(snapshot.collapsed, "phone-sheet-collapses").toEqual(true);
            expect(draft?.finish !== null, "collapse-keeps-the-walk").toEqual(true);
            expect(mapVisible, "collapsed-map-is-visible").toEqual(true);
        }
        if (step === 9) {
            expect(snapshot.collapsed, "phone-sheet-reopens").toEqual(false);
            expect(snapshot.preview !== null, "reopen-keeps-the-preview").toEqual(true);
            expect(snapshot.answerDisabled, "reopen-keeps-the-answer").toEqual(false);
        }
        if (step === 10) {
            expect(snapshot.preview?.selected, "phone-preview-is-reversible").toEqual("keep");
            expect(snapshot.kinds, "phone-preview-records-no-clue").toEqual([]);
        }
        if (step === 11) {
            expect(snapshot.panel, "phone-answer-returns-to-map").toEqual(null);
            expect(snapshot.kinds, "phone-hotter-records-a-clue").toEqual(["thermometer"]);
            expect(snapshot.answers, "phone-hotter-is-a-keep").toEqual(["keep"]);
            expect(snapshot.summary?.answer, "phone-summary-names-hotter").toEqual("keep");
            expect(
                roughly(snapshot.summary?.remainingPercent ?? null, state.preview?.keep ?? null),
                "phone-result-matches-the-hotter-preview"
            ).toEqual(true);
        }
        if (step === 12) {
            expect(snapshot.kinds, "phone-undo-removes-the-clue").toEqual([]);
            expect(snapshot.summary, "phone-undo-clears-the-summary").toEqual(null);
            expect(
                snapshot.remainingText?.startsWith("100%"),
                "phone-undo-restores-the-city"
            ).toEqual(true);
        }
    },
});
