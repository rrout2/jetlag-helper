import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const LOCATION_B = { latitude: 37.7849, longitude: -122.4094 };
const NEAR = { latitude: 37.7799, longitude: -122.4194 };

const ACTIONS: SeekerAction[] = [
    { op: "mockLocation", mode: "fixed" },
    // Two different question types waiting for the hider.
    { op: "savePendingRadar", radius: { preset: 0.25 } },
    { op: "savePendingMatching", category: MapStatus.HOSPITALS },
    { op: "toggleLandmark", category: MapStatus.THEATERS },
    // Walking and exploring layers must not rewrite a frozen question.
    { op: "moveLocation", at: LOCATION_B },
    { op: "openPendingFromMap" },
    { op: "openPending", index: 0 },
    { op: "answerPending", index: 0, answer: "keep" },
    { op: "undoAnswer" },
    { op: "openPending", index: 1 },
    { op: "answerPending", index: 1, answer: "exclude" },
    { op: "undoAnswer" },
    // Answer out of ask order: Matching was set aside second but answered first.
    { op: "answerPending", index: 1, answer: "exclude" },
    { op: "answerPending", index: 0, answer: "keep" },
    // A live walk is independent of the one draft slot.
    { op: "askThermometer" },
    { op: "setThermometerTarget", preset: 0.5 },
    { op: "startThermometerWalk" },
    { op: "moveLocation", at: NEAR },
    { op: "closePanel" },
    { op: "openRadarPrompt" },
    { op: "pickRadarAt" },
    { op: "setRadarRadius", preset: 3 },
    { op: "closePanel" },
    // Confirming and queuing the walk must leave the Radar draft untouched.
    { op: "askThermometer" },
    { op: "confirmThermometerFinish" },
    { op: "setAsideThermometer" },
    { op: "reload" },
    { op: "openPendingFromMap" },
    { op: "openPending", index: 0 },
    { op: "answerPending", index: 0, answer: "keep" },
    { op: "openClues" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-cross-question-journey",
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
        if (step === 2) {
            expect(snapshot.pending.count, "radar-set-aside").toEqual(1);
            expect(snapshot.pending.kinds, "radar-pending-kind").toEqual(["radar"]);
            expect(snapshot.pendingIndicator?.count, "map-shows-one-pending").toEqual(1);
        }
        if (step === 3) {
            expect(snapshot.pending.kinds, "matching-can-await-an-answer").toEqual([
                "radar",
                "matching",
            ]);
            expect(snapshot.pending.radii, "radar-radius-frozen").toEqual([0.25]);
        }
        if (step === 4) {
            expect(snapshot.pending.count, "layer-choice-does-not-answer").toEqual(2);
            expect(snapshot.landmarkLayers, "layer-choice-saved").toEqual([MapStatus.THEATERS]);
            expect(snapshot.visibleLayers, "temporary-question-layer-gone").toEqual([
                MapStatus.THEATERS,
            ]);
        }
        if (step === 5) {
            expect(snapshot.pending.count, "moving-does-not-answer").toEqual(2);
            expect(snapshot.pending.centers[0], "radar-center-frozen").toEqual({
                longitude: -122.4194,
                latitude: 37.7749,
            });
            expect(snapshot.pending.centers[1], "matching-anchor-frozen").toEqual({
                longitude: -122.4194,
                latitude: 37.7749,
            });
        }
        if (step === 6) {
            expect(snapshot.panel, "map-shortcut-opens-clues").toEqual("clues");
            expect(snapshot.pendingRows.map(({ kind }) => kind), "both-pending-listed").toEqual([
                "radar",
                "matching",
            ]);
        }
        if (step === 7) {
            expect(snapshot.pendingPanel?.kind, "frozen-radar-detail").toEqual("radar");
            expect(snapshot.pendingPanel?.detail?.startsWith("0.25 mi"), "radius-shown")
                .toEqual(true);
            expect(snapshot.pendingGeometry, "pending-question-drawn").toEqual("radar");
        }
        if (step === 8) {
            expect(snapshot.pending.count, "answered-pending-leaves-queue").toEqual(1);
            expect(snapshot.kinds, "radar-recorded").toEqual(["radar"]);
            expect(snapshot.summary?.answer, "radar-result-shown").toEqual("keep");
            expect(snapshot.summary?.impactPercent !== null, "result-shows-impact").toEqual(true);
        }
        if (step === 9) {
            expect(snapshot.pending.count, "undo-restores-pending").toEqual(2);
            expect(snapshot.clues, "undo-removes-answer").toEqual(0);
            expect(snapshot.pending.kinds, "restored-in-ask-order").toEqual([
                "radar",
                "matching",
            ]);
        }
        if (step === 10) {
            expect(snapshot.pendingPanel?.kind, "frozen-matching-detail").toEqual("matching");
            expect(snapshot.pendingPanel?.answers, "matching-uses-hider-words").toEqual([
                "Yes, same",
                "No, different",
            ]);
            expect(snapshot.pendingPanel?.detail?.startsWith("Search point"), "anchor-shown")
                .toEqual(true);
            expect(snapshot.pendingGeometry, "matching-region-drawn").toEqual("matching");
            expect(snapshot.pending.labels[1]?.length > 0, "landmark-name-frozen").toEqual(true);
        }
        if (step === 11) {
            expect(snapshot.pending.count, "matching-answer-leaves-radar").toEqual(1);
            expect(snapshot.kinds, "matching-recorded").toEqual(["matching"]);
            expect(snapshot.answers, "no-different-recorded").toEqual(["exclude"]);
        }
        if (step === 12) {
            expect(snapshot.pending.count, "matching-undo-restores-pending").toEqual(2);
            expect(snapshot.clues, "matching-undo-removes-answer").toEqual(0);
        }
        if (step === 13) {
            expect(snapshot.pending.kinds, "matching-answered-out-of-order").toEqual(["radar"]);
            expect(snapshot.kinds, "matching-first-in-answer-order").toEqual(["matching"]);
        }
        if (step === 14) {
            expect(snapshot.pending.count, "radar-answered-last").toEqual(0);
            expect(snapshot.kinds, "answer-order-not-ask-order").toEqual([
                "matching",
                "radar",
            ]);
            expect(snapshot.answers, "mixed-answers-recorded").toEqual([
                "exclude",
                "keep",
            ]);
        }
        if (step === 15) {
            expect(snapshot.panel, "thermometer-open-with-gps").toEqual("thermometer");
            expect(snapshot.draft, "walk-has-no-draft-yet").toEqual(null);
        }
        if (step === 17) {
            expect(snapshot.activeWalk !== null, "live-walk-started").toEqual(true);
            expect(snapshot.draft, "walk-freed-the-draft-slot").toEqual(null);
        }
        if (step === 19) {
            expect(snapshot.panel, "panel-closed-with-walk-active").toEqual(null);
            expect(snapshot.activeWalk !== null, "walk-survives-close").toEqual(true);
        }
        if (step === 23) {
            expect(snapshot.draft?.kind, "separate-radar-draft-saved").toEqual("radar");
            expect(snapshot.activeWalk !== null, "walk-survives-draft").toEqual(true);
        }
        if (step === 26) {
            expect(snapshot.pending.kinds, "confirmed-walk-queued").toEqual(["thermometer"]);
            expect(snapshot.draft?.kind, "queue-keeps-radar-draft").toEqual("radar");
            expect(snapshot.activeWalk, "queued-walk-stops-tracking").toEqual(null);
        }
        if (step === 27) {
            expect(snapshot.clues, "answers-survive-reload").toEqual(2);
            expect(snapshot.pending.count, "pending-survives-reload").toEqual(1);
            expect(snapshot.pending.kinds, "pending-kind-survives-reload").toEqual([
                "thermometer",
            ]);
            expect(snapshot.draft?.kind, "draft-survives-reload").toEqual("radar");
            expect(snapshot.landmarkLayers, "chosen-layers-survive-reload").toEqual([
                MapStatus.THEATERS,
            ]);
            expect(snapshot.visibleLayers, "question-layers-do-not-replace-choice").toEqual([
                MapStatus.THEATERS,
            ]);
        }
        if (step === 29) {
            expect(snapshot.pendingPanel?.kind, "frozen-thermometer-detail").toEqual(
                "thermometer"
            );
            expect(snapshot.pendingPanel?.detail?.startsWith("Finish"), "finish-shown")
                .toEqual(true);
            expect(snapshot.pendingGeometry, "thermometer-region-drawn").toEqual("thermometer");
        }
        if (step === 30) {
            expect(snapshot.pending.count, "mixed-queue-emptied").toEqual(0);
            expect(snapshot.kinds, "thermometer-recorded-last").toEqual([
                "matching",
                "radar",
                "thermometer",
            ]);
            expect(snapshot.summary?.answer, "thermometer-result-shown").toEqual("keep");
        }
        if (step === 31) {
            expect(snapshot.panel, "shared-log-after-mixed-queue").toEqual("clues");
            expect(snapshot.rows.map(({ kind }) => kind), "chronological-log-newest-first").toEqual([
                "thermometer",
                "radar",
                "matching",
            ]);
            expect(snapshot.rows.every(({ impact }) => impact !== null), "impacts-recalculated")
                .toEqual(true);
            expect(snapshot.pending.count, "no-pending-left-in-log").toEqual(0);
        }
    },
});
