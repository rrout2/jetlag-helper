import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    SECOND_RADAR_POINT,
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "addRadar", answer: "keep", radius: { preset: 1 } },
    {
        op: "addRadar",
        answer: "exclude",
        radius: { preset: 1 },
        at: SECOND_RADAR_POINT,
    },
    { op: "openClues" },
    { op: "expandClue", index: 0 },
    { op: "reverseClue", index: 0 },
    { op: "toggleClue", index: 1 },
    { op: "reload" },
    { op: "openClues" },
    { op: "reverseClue", index: 0 },
    { op: "removeClue", index: 0 },
];

type WorldState = {
    remainingAtHistory: string | null;
    remainingAfterReverse: string | null;
};

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-clue-history",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: (): WorldState => ({
        remainingAtHistory: null,
        remainingAfterReverse: null,
    }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act({ hosts, state, snapshots }, action) {
        if (action.op === "expandClue") {
            state.remainingAtHistory = snapshots.seeker.remainingText;
        }
        if (action.op === "toggleClue") {
            state.remainingAfterReverse = snapshots.seeker.remainingText;
        }
        hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 3) {
            expect(snapshot.panel, "history-open").toEqual("clues");
            expect(
                snapshot.rows.map(({ answer }) => answer),
                "newest-answer-first"
            ).toEqual(["Outside", "Inside"]);
            expect(
                snapshot.rows.map(({ timestampIso }) => timestampIso !== null),
                "every-row-has-an-absolute-time"
            ).toEqual([true, true]);
            expect(
                snapshot.rows.every(({ timestampIso }) =>
                    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(timestampIso ?? "")
                ),
                "times-are-not-relative"
            ).toEqual(true);
            expect(
                snapshot.rows.map(({ impact }) => /eliminated|No area/.test(impact ?? "")),
                "every-row-shows-its-impact"
            ).toEqual([true, true]);
            expect(
                snapshot.rows.map(({ expanded }) => expanded),
                "rows-start-collapsed"
            ).toEqual([false, false]);
        }
        if (step === 4) {
            expect(snapshot.rows[0].expanded, "expanded-row-is-open").toEqual(true);
            expect(snapshot.rows[1].expanded, "other-rows-stay-closed").toEqual(false);
            expect(snapshot.inspectedClue, "expanded-clue-highlights-the-map").toEqual(
                snapshot.rows[0].id
            );
            expect(
                /mi[\s\S]*lat, lng/.test(snapshot.rows[0].details ?? ""),
                "details-describe-the-question-without-repeating-its-title"
            ).toEqual(true);
            expect(
                /remaining/.test(snapshot.rows[0].remaining ?? ""),
                "details-report-the-area-after-the-answer"
            ).toEqual(true);
        }
        if (step === 5) {
            expect(
                snapshot.rows.map(({ answer }) => answer),
                "reverse-updates-the-visible-reply"
            ).toEqual(["Inside", "Inside"]);
            expect(snapshot.answers, "reverse-is-saved").toEqual(["keep", "keep"]);
            expect(snapshot.remainingText === state.remainingAtHistory,
                "remaining-area-follows-the-reverse").toEqual(false);
        }
        if (step === 6) {
            expect(snapshot.clues, "disabled-answer-stays-in-history").toEqual(2);
            expect(snapshot.activeClues, "disabled-answer-no-longer-constrains").toEqual(1);
            expect(
                snapshot.rows.map(({ enabled }) => enabled),
                "log-shows-the-disabled-row"
            ).toEqual([true, false]);
            expect(snapshot.rows[1].impact, "disabled-row-has-no-effect").toEqual(
                "No effect"
            );
            expect(snapshot.remainingText === state.remainingAfterReverse,
                "overall-area-recalculated").toEqual(false);
        }
        if (step === 8) {
            expect(
                snapshot.rows.map(({ answer }) => answer),
                "replies-survive-reload"
            ).toEqual(["Inside", "Inside"]);
            expect(
                snapshot.rows.map(({ enabled }) => enabled),
                "enabled-state-survives-reload"
            ).toEqual([true, false]);
            expect(
                snapshot.rows.every(({ timestampIso }) => timestampIso !== null),
                "times-survive-reload"
            ).toEqual(true);
            expect(
                snapshot.rows.every(({ impact }) => impact !== null),
                "impacts-survive-reload"
            ).toEqual(true);
        }
        if (step === 9) {
            expect(
                snapshot.rows.map(({ answer }) => answer),
                "second-reverse-updates-the-reply"
            ).toEqual(["Outside", "Inside"]);
            expect(snapshot.answers, "second-reverse-is-saved").toEqual([
                "keep",
                "exclude",
            ]);
        }
        if (step === 10) {
            expect(snapshot.clues, "delete-removes-one-answer").toEqual(1);
            expect(snapshot.activeClues, "only-the-disabled-answer-remains").toEqual(0);
            expect(snapshot.rows.map(({ enabled }) => enabled), "log-keeps-the-other-row")
                .toEqual([false]);
            expect(snapshot.conflict, "no-conflict-after-delete").toEqual(false);
        }
    },
});
