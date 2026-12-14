import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "phoneNav" },
    { op: "mockLocation", mode: "denied" },
    { op: "openAsk" },
    { op: "askMatching" },
    { op: "askMatchingCategory", category: MapStatus.HOSPITALS },
    { op: "matchingConfirmCrosshair", drag: { dx: 60, dy: 0 } },
    // The map must stay reachable while a phone sheet is open.
    { op: "collapsePanel" },
    { op: "reopenPanel" },
    { op: "matchingSelectPreview", answer: "exclude" },
    { op: "savePendingMatching", category: MapStatus.HOSPITALS },
    { op: "openPendingFromMap" },
    { op: "openPending", index: 0 },
    { op: "answerPending", index: 0, answer: "exclude" },
    { op: "undoAnswer" },
    { op: "reload" },
    { op: "openPendingFromMap" },
    { op: "openPending", index: 0 },
    { op: "answerPending", index: 0, answer: "keep" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-cross-question-phone",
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
        if (step === 4) {
            expect(snapshot.locationStatus, "phone-has-no-noise-from-gps").toEqual(null);
        }
        if (step === 5) {
            expect(snapshot.matching?.locationStatus, "gps-denial-is-explained").toEqual("denied");
        }
        if (step === 6) {
            expect(snapshot.matching?.canAnswer, "crosshair-selects-a-region").toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.panelCollapsed, "phone-sheet-collapses").toEqual(true);
            expect(snapshot.nav.reachable, "nav-reachable-with-sheet-open").toEqual(true);
            expect(
                (snapshot.panelRect?.top ?? 0) > snapshot.viewport.height / 4,
                "map-visible-above-sheet"
            ).toEqual(true);
        }
        if (step === 8) {
            expect(snapshot.panelCollapsed, "phone-sheet-reopens").toEqual(false);
        }
        if (step === 10) {
            expect(snapshot.pending.count, "matching-awaits-answer-on-phone").toEqual(1);
            expect(snapshot.pending.kinds, "phone-pending-kind").toEqual(["matching"]);
            expect(snapshot.pendingIndicator?.count, "phone-map-shows-pending").toEqual(1);
        }
        if (step === 13) {
            expect(snapshot.pending.count, "phone-answer-empties-queue").toEqual(0);
            expect(snapshot.answers, "phone-recorded-no-different").toEqual(["exclude"]);
            expect(snapshot.summary?.answer, "phone-result-shown").toEqual("exclude");
        }
        if (step === 14) {
            expect(snapshot.pending.count, "phone-undo-restores-pending").toEqual(1);
            expect(snapshot.clues, "phone-undo-removes-clue").toEqual(0);
        }
        if (step === 15) {
            expect(snapshot.pending.count, "phone-pending-survives-reload").toEqual(1);
        }
        if (step === 18) {
            expect(snapshot.answers, "phone-answers-after-reload").toEqual(["keep"]);
        }
    },
});
