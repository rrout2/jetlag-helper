import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "phoneNav" },
    { op: "openLayers" },
    { op: "dragPanel", dy: 90 },
    { op: "dragPanel", dy: -90 },
    { op: "openAsk" },
    { op: "phonePickRadar" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-ask-phone",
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
            expect(snapshot.nav.reachable, "phone-nav-reachable").toEqual(true);
            expect(snapshot.nav.lowerHalf, "phone-nav-within-thumb-reach").toEqual(true);
            expect(snapshot.askHint, "phone-hint-points-at-ask").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.panel, "phone-layers-open").toEqual("layers");
            expect(snapshot.nav.reachable, "phone-nav-not-covered-by-sheet").toEqual(true);
            expect(
                (snapshot.panelRect?.top ?? 0) > snapshot.viewport.height / 4,
                "phone-map-visible-above-sheet"
            ).toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.panelCollapsed, "phone-sheet-drags-collapsed").toEqual(true);
            expect(snapshot.controls.layers, "phone-collapsed-hides-body").toEqual(false);
            expect(snapshot.nav.reachable, "phone-nav-after-drag").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.panelCollapsed, "phone-sheet-drags-open").toEqual(false);
            expect(snapshot.controls.layers, "phone-dragged-open-shows-body").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.panel, "phone-ask-open").toEqual("ask");
            expect(snapshot.askHint, "phone-hint-hidden-over-sheet").toEqual(false);
            expect(snapshot.nav.reachable, "phone-idle-nav-hidden-while-asking")
                .toEqual(false);
        }
        if (step === 6) {
            expect(snapshot.panel, "phone-radar-open").toEqual("radar");
            expect(snapshot.controls.radar, "phone-radar-controls").toEqual(true);
            expect(snapshot.pinVisible, "phone-pin-clear-of-sheet").toEqual(true);
            expect(snapshot.nav.reachable, "phone-question-hides-map-nav")
                .toEqual(false);
            expect(
                (snapshot.panelRect?.top ?? 0) > snapshot.viewport.height / 4,
                "phone-map-still-visible"
            ).toEqual(true);
        }
    },
});
