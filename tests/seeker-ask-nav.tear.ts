import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "noop" },
    { op: "dismissAskHint" },
    { op: "reload" },
    { op: "openAsk" },
    { op: "askRadar" },
    { op: "pickRadarAt" },
    { op: "panelBack" },
    { op: "askMatching" },
    { op: "panelBack" },
    { op: "askThermometer" },
    { op: "panelBack" },
    { op: "openLayers" },
    { op: "toggleLayersOverlay" },
    { op: "collapsePanel" },
    { op: "reopenPanel" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-ask-nav",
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
        if (step === 1) {
            expect(snapshot.askHint, "first-use-hint-visible").toEqual(true);
            expect(snapshot.hintDismissed, "hint-starts-undismissed").toEqual(false);
            expect(snapshot.nav.reachable, "nav-buttons-reachable").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.askHint, "hint-dismissed").toEqual(false);
            expect(snapshot.hintDismissed, "hint-dismissal-saved").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.askHint, "dismissed-hint-stays-hidden").toEqual(false);
            expect(snapshot.hintDismissed, "dismissal-survives-reload").toEqual(true);
            expect(snapshot.nav.labels, "nav-advertises-clues-ask-layers").toEqual([
                "Clues 0",
                "Ask",
                "Layers",
            ]);
        }
        if (step === 4) {
            expect(snapshot.panel, "ask-picker-open").toEqual("ask");
            expect(snapshot.controls.ask, "ask-picker-rendered").toEqual(true);
            expect(snapshot.canGoBack, "picker-is-the-root").toEqual(false);
        }
        if (step === 5) {
            expect(snapshot.panel, "ask-reaches-radar").toEqual("radar");
            expect(snapshot.controls.radar, "radar-controls-rendered").toEqual(true);
            expect(snapshot.canGoBack, "question-can-go-back").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.panel, "radar-stays-open-after-pick").toEqual("radar");
            expect(snapshot.pinVisible, "selected-point-stays-visible").toEqual(true);
            expect(
                (snapshot.panelRect?.right ?? snapshot.viewport.width) <
                    snapshot.viewport.width / 2,
                "desktop-panel-floats-beside-map"
            ).toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.panel, "back-returns-to-picker").toEqual("ask");
        }
        if (step === 8) {
            expect(snapshot.panel, "ask-reaches-matching").toEqual("matching");
            expect(snapshot.controls.matching, "matching-controls-rendered").toEqual(true);
        }
        if (step === 9) {
            expect(snapshot.panel, "matching-back-to-picker").toEqual("ask");
        }
        if (step === 10) {
            expect(snapshot.panel, "ask-reaches-thermometer").toEqual("thermometer");
            expect(snapshot.controls.thermometer, "thermometer-controls-rendered").toEqual(true);
        }
        if (step === 11) {
            expect(snapshot.panel, "thermometer-back-to-picker").toEqual("ask");
        }
        if (step === 12) {
            expect(snapshot.panel, "layers-panel-open").toEqual("layers");
            expect(snapshot.controls.layers, "layers-controls-rendered").toEqual(true);
            expect(snapshot.overlayVisible, "overlay-starts-on").toEqual(true);
        }
        if (step === 13) {
            expect(snapshot.overlayVisible, "layers-toggles-overlay").toEqual(false);
        }
        if (step === 14) {
            expect(snapshot.panelCollapsed, "sheet-collapses").toEqual(true);
            expect(snapshot.controls.layers, "collapsed-sheet-hides-body").toEqual(false);
            expect(snapshot.nav.reachable, "nav-survives-collapse").toEqual(true);
        }
        if (step === 15) {
            expect(snapshot.panelCollapsed, "sheet-reopens").toEqual(false);
            expect(snapshot.controls.layers, "reopened-sheet-shows-body").toEqual(true);
        }
    },
});
