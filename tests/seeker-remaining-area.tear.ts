import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    SECOND_RADAR_POINT,
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "openClues" },
    { op: "addRadar", answer: "keep", radius: { preset: 0.25 } },
    { op: "toggleRemainingOverlay" },
    { op: "toggleRemainingOverlay" },
    {
        op: "addRadar",
        answer: "keep",
        radius: { preset: 0.25 },
        at: SECOND_RADAR_POINT,
    },
    { op: "toggleClue", index: 1 },
    { op: "fitRemaining" },
];

function percent(text: string | null): number | null {
    const match = /([\d.]+)%/.exec(text ?? "");
    return match ? Number(match[1]) : null;
}

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-remaining-area",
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
            expect(snapshot.activeClues, "nothing-active").toEqual(0);
            expect(snapshot.remainingText?.startsWith("100%"), "no-answers-show-100-percent")
                .toEqual(true);
            expect(snapshot.remainingOverlay, "no-answers-draw-nothing").toEqual(false);
            expect(snapshot.remainingFitEnabled, "whole-city-can-be-fitted").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.activeClues, "one-keep-active").toEqual(1);
            expect(snapshot.conflict, "one-keep-has-area").toEqual(false);
            expect(snapshot.remainingOverlay, "one-keep-draws-area").toEqual(true);
            const share = percent(snapshot.remainingText);
            expect(share !== null && share > 0 && share < 100, "one-keep-shrinks-the-share")
                .toEqual(true);
            expect(snapshot.remainingFitEnabled, "one-keep-can-be-fitted").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.remainingOverlay, "hidden-overlay-draws-nothing").toEqual(false);
            expect(snapshot.remainingText !== null, "percentage-stays-visible").toEqual(true);
            expect(snapshot.remainingFitEnabled, "hidden-overlay-can-still-be-fitted").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.remainingOverlay, "overlay-returns").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.activeClues, "two-keeps-active").toEqual(2);
            expect(snapshot.conflict, "disjoint-keeps-conflict").toEqual(true);
            expect(snapshot.remainingOverlay, "empty-area-draws-nothing").toEqual(false);
            expect(snapshot.remainingText?.includes("No possible area"), "conflict-is-shown")
                .toEqual(true);
            expect(snapshot.remainingFitEnabled, "empty-area-cannot-be-fitted").toEqual(false);
        }
        if (step === 6) {
            expect(snapshot.activeClues, "one-keep-after-disable").toEqual(1);
            expect(snapshot.conflict, "disable-clears-conflict").toEqual(false);
            expect(snapshot.remainingOverlay, "single-keep-redraws-area").toEqual(true);
            expect(percent(snapshot.remainingText) !== null, "percentage-returns").toEqual(true);
            expect(snapshot.remainingFitEnabled, "recovered-area-can-be-fitted").toEqual(true);
        }
        if (step === 7) {
            // Fitting zooms to the remaining circle without changing the share.
            expect(snapshot.view !== null && (snapshot.view.zoom ?? 0) > 12.5, "fit-zooms-in")
                .toEqual(true);
            // The log lists newest answers first, so the disabled row is not
            // always the later one. Center on the radar clue that still counts.
            const radarEnabled = snapshot.kinds
                .map((kind, index) => (kind === "radar" ? snapshot.enabled[index] : null))
                .filter((enabled): enabled is boolean => enabled !== null);
            const remaining = snapshot.centers.filter((_, index) => radarEnabled[index]);
            expect(remaining.length, "one-radar-area-remains").toEqual(1);
            const center = remaining[0];
            expect(
                Math.abs((snapshot.view?.longitude ?? 0) - center.longitude) < 0.02 &&
                    Math.abs((snapshot.view?.latitude ?? 0) - center.latitude) < 0.02,
                "fit-centers-on-the-remaining-area"
            ).toEqual(true);
            expect(snapshot.remainingOverlay, "fit-keeps-the-outline").toEqual(true);
        }
    },
});
