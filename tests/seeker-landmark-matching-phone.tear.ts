import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const HOSPITALS = MapStatus.HOSPITALS;
const MOUNTAINS = MapStatus.MOUNTAINS;

const ACTIONS: SeekerAction[] = [
    { op: "phoneNav" },
    // GPS is denied: the fallback is explained and a crosshair is offered.
    { op: "mockLocation", mode: "denied" },
    { op: "askMatching" },
    { op: "askMatchingCategory", category: HOSPITALS },
    { op: "matchingConfirmCrosshair", drag: { dx: 60, dy: 0 } },
    { op: "matchingSelectPreview", answer: "exclude" },
    { op: "matchingAnswer", answer: "exclude" },
    { op: "undoAnswer" },
    // A different category reuses the phone crosshair and a marker override.
    { op: "askMatching" },
    { op: "askMatchingCategory", category: MOUNTAINS },
    { op: "matchingConfirmCrosshair", drag: { dx: -80, dy: 20 } },
    { op: "matchingOverride", category: MOUNTAINS, name: "" },
    { op: "matchingSelectPreview", answer: "keep" },
    { op: "matchingAnswer", answer: "keep" },
    { op: "openClues" },
];

type WorldState = {
    firstAnchor: string | null;
    secondAnchor: string | null;
};

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-landmark-matching-phone",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ firstAnchor: null, secondAnchor: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        const matching = world.snapshots.seeker.matching;
        if (action.op === "matchingConfirmCrosshair") {
            if (matching?.category === HOSPITALS) {
                world.state.firstAnchor = matching?.anchor ?? null;
            }
            if (matching?.category === MOUNTAINS) {
                world.state.secondAnchor = matching?.anchor ?? null;
            }
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 2) {
            expect(snapshot.draft, "denied-gps-starts-clean").toEqual(null);
        }
        if (step === 3) {
            expect(snapshot.panel, "phone-matching-open").toEqual("matching");
            expect(snapshot.matching?.category, "phone-matching-starts-without-category")
                .toEqual(null);
            expect(snapshot.crosshair, "crosshair-hidden-until-picking").toEqual(false);
            expect(snapshot.matching?.anchor, "no-point-without-gps-or-pick").toEqual(null);
            expect(snapshot.nav.reachable, "asking-hides-idle-map-nav").toEqual(false);
        }
        if (step === 4) {
            expect(snapshot.matching?.category, "phone-category-selected").toEqual(HOSPITALS);
            expect(snapshot.matching?.locationStatus, "denied-gps-explained").toEqual("denied");
            expect(snapshot.matching?.name, "no-proposal-without-a-point").toEqual(null);
        }
        if (step === 5) {
            expect(snapshot.matching?.anchor !== null, "crosshair-confirms-point").toEqual(true);
            expect(snapshot.crosshair, "crosshair-hidden-after-confirm").toEqual(false);
            expect(snapshot.matching?.name !== null, "nearest-hospital-proposed").toEqual(true);
            expect(
                (snapshot.panelRect?.top ?? 0) > snapshot.viewport.height / 4,
                "map-visible-above-sheet"
            ).toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.matching?.preview?.selected, "phone-preview-selectable")
                .toEqual("exclude");
        }
        if (step === 7) {
            expect(snapshot.panel, "phone-answer-closes-to-map").toEqual(null);
            expect(snapshot.answers, "phone-different-recorded").toEqual(["exclude"]);
            expect(snapshot.summary?.answer, "phone-summary-names-different").toEqual("exclude");
        }
        if (step === 8) {
            expect(snapshot.clues, "phone-undo-removes-answer").toEqual(0);
            expect(snapshot.summary, "phone-undo-clears-result").toEqual(null);
        }
        if (step === 10) {
            expect(snapshot.matching?.category, "phone-second-category").toEqual(MOUNTAINS);
            expect(snapshot.matching?.anchor, "fresh-question-starts-without-point").toEqual(null);
        }
        if (step === 11) {
            expect(
                snapshot.matching?.anchor !== null &&
                    snapshot.matching?.anchor !== state.firstAnchor,
                "second-crosshair-moves-the-question"
            ).toEqual(true);
            expect(snapshot.matching?.name !== null, "mountain-proposed").toEqual(true);
        }
        if (step === 12) {
            expect(
                snapshot.matching?.name !== null,
                "phone-marker-override"
            ).toEqual(true);
            expect(snapshot.matching?.overridden, "phone-override-visible").toEqual(true);
        }
        if (step === 13) {
            expect(snapshot.matching?.preview?.selected, "phone-keep-preview").toEqual("keep");
            expect(snapshot.clues, "phone-preview-records-nothing").toEqual(0);
        }
        if (step === 14) {
            expect(snapshot.panel, "phone-same-returns-to-map").toEqual(null);
            expect(snapshot.answers, "phone-same-recorded").toEqual(["keep"]);
            expect(snapshot.summary?.answer, "phone-summary-names-same").toEqual("keep");
            expect(snapshot.draft, "phone-answered-clears-draft").toEqual(null);
        }
        if (step === 15) {
            expect(snapshot.panel, "phone-log-open").toEqual("clues");
            expect(snapshot.rows.map(({ answer }) => answer), "phone-log-shows-same")
                .toEqual(["Keep"]);
        }
    },
});
