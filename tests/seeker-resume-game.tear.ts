import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 1 } },
    { op: "setOverlayVisible", visible: false },
    // Disable and reverse the clue, then leave before the delayed save runs.
    { op: "rapidChangesThenReload", index: 0 },
    { op: "setOverlayVisible", visible: true },
    { op: "toggleClue", index: 0 },
    { op: "reload" },
];

type WorldState = { answeredAtBefore: string | null };

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-resume-game",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ answeredAtBefore: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "rapidChangesThenReload") {
            world.state.answeredAtBefore = world.snapshots.seeker.answeredAt[0] ?? null;
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        const [answeredAt] = snapshot.answeredAt;
        if (step === 1) {
            expect(snapshot.clues, "radar-saved").toEqual(1);
            expect(snapshot.activeClues, "radar-constrains-search").toEqual(1);
            expect(snapshot.answers, "inside-kept").toEqual(["keep"]);
            expect(snapshot.enabled, "radar-enabled").toEqual([true]);
            expect(ISO_TIMESTAMP.test(answeredAt ?? ""), "answer-has-timestamp").toEqual(true);
            expect(snapshot.remainingOverlay, "remaining-territory-shown").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.overlayVisible, "overlay-preference-saved").toEqual(false);
            expect(snapshot.remainingOverlay, "overlay-preference-hides-territory").toEqual(false);
            expect(snapshot.clues, "deduction-kept").toEqual(1);
            expect(snapshot.activeClues, "answer-still-constrains-search").toEqual(1);
        }
        if (step === 3) {
            expect(snapshot.clues, "rapid-change-clue-kept").toEqual(1);
            expect(snapshot.enabled, "rapid-disable-saved-on-exit").toEqual([false]);
            expect(snapshot.answers, "rapid-reverse-saved-on-exit").toEqual(["exclude"]);
            expect(snapshot.answeredAt[0], "answer-timestamp-survives-exit").toEqual(
                state.answeredAtBefore
            );
            expect(snapshot.overlayVisible, "preference-survives-exit").toEqual(false);
            expect(snapshot.rows.map(({ answer }) => answer), "visible-answer-after-exit").toEqual([
                "Outside",
            ]);
            expect(snapshot.rows.map(({ enabled }) => enabled), "visible-state-after-exit").toEqual([
                false,
            ]);
        }
        if (step === 4) {
            expect(snapshot.overlayVisible, "overlay-preference-restored").toEqual(true);
            expect(snapshot.activeClues, "disabled-answer-still-disabled").toEqual(0);
            expect(snapshot.remainingOverlay, "no-enabled-answers-shows-no-territory").toEqual(false);
        }
        if (step === 5) {
            expect(snapshot.enabled, "re-enabled-answer-saved").toEqual([true]);
            expect(snapshot.answers, "reversed-answer-kept").toEqual(["exclude"]);
            expect(snapshot.activeClues, "re-enabled-answer-constrains-search").toEqual(1);
            expect(snapshot.remainingOverlay, "restored-territory-redrawn").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.clues, "clue-survives-reload").toEqual(1);
            expect(snapshot.enabled, "enabled-state-survives-reload").toEqual([true]);
            expect(snapshot.answers, "reverse-answer-survives-reload").toEqual(["exclude"]);
            expect(snapshot.answeredAt[0], "timestamp-survives-reload").toEqual(
                state.answeredAtBefore
            );
            expect(snapshot.overlayVisible, "preference-survives-reload").toEqual(true);
            expect(snapshot.isDarkMode, "unrelated-preference-untouched").toEqual(false);
            expect(snapshot.remainingOverlay, "territory-survives-reload").toEqual(true);
        }
    },
});
