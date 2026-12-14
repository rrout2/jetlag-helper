import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const LOCATION_A = { latitude: 37.7749, longitude: -122.4194 };
const LOCATION_B = { latitude: 37.7849, longitude: -122.4094 };

const ACTIONS: SeekerAction[] = [
    // Two questions are asked from different captured locations.
    { op: "mockLocation", mode: "fixed" },
    { op: "savePendingRadar", radius: { preset: 0.5 } },
    { op: "moveLocation", at: LOCATION_B },
    { op: "savePendingRadar", radius: { preset: 1 } },
    // Both survive a reload without constraining the map.
    { op: "reload" },
    // The map shortcut opens the queue directly.
    { op: "openPendingFromMap" },
    { op: "openPending", index: 1 },
    { op: "closePanel" },
    // Answer the newer question first, then undo to restore it as pending.
    { op: "answerPending", index: 1, answer: "exclude" },
    { op: "undoAnswer" },
    // Answer the newer question again, keep it, and leave the older pending.
    { op: "answerPending", index: 1, answer: "keep" },
    // A separate draft is started and closed without touching the queue.
    { op: "askRadar" },
    { op: "pickRadarAt" },
    { op: "setRadarRadius", preset: 3 },
    { op: "closePanel" },
    // The older pending question is answered last, in answer order after the
    // newer one, with the separate draft still saved.
    { op: "answerPending", index: 0, answer: "keep" },
    { op: "reload" },
    { op: "openClues" },
];

type Remembered = {
    firstId: string | null;
    secondId: string | null;
    firstCenter: { longitude: number; latitude: number } | null;
    secondCenter: { longitude: number; latitude: number } | null;
    firstAskedAt: string | null;
    secondAskedAt: string | null;
};

function samePoint(
    a: { longitude: number; latitude: number } | null,
    b: { longitude: number; latitude: number } | null
): boolean {
    return a !== null && b !== null &&
        Math.abs(a.longitude - b.longitude) < 1e-9 &&
        Math.abs(a.latitude - b.latitude) < 1e-9;
}

function roughly(a: number | null, b: number | null, tolerance = 1.1): boolean {
    return a !== null && b !== null && Math.abs(a - b) <= tolerance;
}

function percent(text: string | null | undefined): number | null {
    const match = /([\d.]+)%/.exec(text ?? "");
    return match ? Number(match[1]) : null;
}

export default test<
    SeekerAction,
    Remembered,
    { seeker: typeof seeker }
>({
    id: "seeker-pending-answers",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({
        firstId: null,
        secondId: null,
        firstCenter: null,
        secondCenter: null,
        firstAskedAt: null,
        secondAskedAt: null,
    }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        const snapshot = world.snapshots.seeker;
        // Snapshots are read-only inside check(), so remember the pending
        // identities captured by the previous action before moving on.
        if (action.op === "moveLocation") {
            world.state.firstId = snapshot.pending.ids[0] ?? null;
            world.state.firstCenter = snapshot.pending.centers[0] ?? null;
            world.state.firstAskedAt = snapshot.pending.askedAt[0] ?? null;
        }
        if (action.op === "reload" && snapshot.pending.count === 2) {
            world.state.secondId = snapshot.pending.ids[1] ?? null;
            world.state.secondCenter = snapshot.pending.centers[1] ?? null;
            world.state.secondAskedAt = snapshot.pending.askedAt[1] ?? null;
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: Remembered;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 2) {
            expect(snapshot.pending.count, "set-aside-is-not-an-answer").toEqual(1);
            expect(snapshot.clues, "pending-records-no-clue").toEqual(0);
            expect(snapshot.activeClues, "pending-does-not-constrain").toEqual(0);
            expect(snapshot.draft, "pending-frees-the-draft").toEqual(null);
            expect(snapshot.panel, "pending-returns-to-map").toEqual(null);
            expect(snapshot.pendingIndicator?.count, "map-shows-one-waiting").toEqual(1);
            expect(
                snapshot.pendingIndicator?.text.includes("1 question"),
                "indicator-count-is-readable"
            ).toEqual(true);
            expect(snapshot.remainingText?.startsWith("100%"), "area-unchanged")
                .toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.pending.count, "two-questions-wait").toEqual(2);
            expect(snapshot.pending.radii, "each-freezes-its-radius").toEqual([0.5, 1]);
            expect(snapshot.pending.ids, "ask-order-is-kept")
                .toEqual([state.firstId, snapshot.pending.ids[1]]);
            expect(
                samePoint(snapshot.pending.centers[0], state.firstCenter),
                "walking-does-not-move-an-earlier-question"
            ).toEqual(true);
            expect(
                samePoint(snapshot.pending.centers[1], LOCATION_B),
                "later-question-captures-the-new-location"
            ).toEqual(true);
            expect(snapshot.pendingIndicator?.count, "indicator-shows-two-waiting").toEqual(2);
        }
        if (step === 5) {
            expect(snapshot.pending.count, "reload-keeps-the-queue").toEqual(2);
            expect(snapshot.pending.ids, "reload-keeps-the-order")
                .toEqual([state.firstId, state.secondId]);
            expect(
                samePoint(snapshot.pending.centers[0], state.firstCenter),
                "reload-keeps-the-first-center"
            ).toEqual(true);
            expect(
                samePoint(snapshot.pending.centers[1], state.secondCenter),
                "reload-keeps-the-second-center"
            ).toEqual(true);
            expect(snapshot.pending.askedAt, "reload-keeps-timestamps")
                .toEqual([state.firstAskedAt, state.secondAskedAt]);
        }
        if (step === 6) {
            expect(snapshot.panel, "indicator-opens-the-clue-log").toEqual("clues");
            expect(snapshot.pendingRows.length, "pending-sit-above-clues").toEqual(2);
            expect(snapshot.pendingRows.map(({ id }) => id), "list-keeps-ask-order")
                .toEqual([state.firstId, state.secondId]);
        }
        if (step === 7) {
            expect(snapshot.panel, "opened-pending-question-has-a-panel").toEqual("pending");
            expect(snapshot.pendingPanel?.kind, "panel-shows-the-frozen-type").toEqual("radar");
            expect(
                snapshot.pendingPanel?.detail.includes("1 mi"),
                "panel-shows-the-frozen-radius"
            ).toEqual(true);
            expect(snapshot.pendingPanel?.answers, "panel-uses-radar-answer-words")
                .toEqual(["Yes, inside", "No, outside"]);
            expect(snapshot.draft, "opening-pending-does-not-create-a-draft").toEqual(null);
            expect(snapshot.clues, "opening-pending-records-no-clue").toEqual(0);
        }
        if (step === 8) {
            expect(snapshot.panel, "closing-pending-returns-to-map").toEqual(null);
            expect(snapshot.pending.count, "closing-keeps-every-pending-question").toEqual(2);
        }
        if (step === 9) {
            // The newer question was answered first, despite being asked second.
            expect(snapshot.panel, "answer-returns-to-map").toEqual(null);
            expect(snapshot.pending.ids, "only-the-answered-question-leaves")
                .toEqual([state.firstId]);
            expect(snapshot.clues, "answer-records-one-clue").toEqual(1);
            expect(
                samePoint(snapshot.centers[0], state.secondCenter),
                "out-of-order-answer-uses-its-own-location"
            ).toEqual(true);
            expect(snapshot.summary?.answer, "summary-names-the-pending-answer")
                .toEqual("exclude");
            expect(snapshot.summary !== null, "pending-answer-shows-a-result").toEqual(true);
            expect(snapshot.pendingIndicator?.count, "indicator-drops-to-one").toEqual(1);
        }
        if (step === 10) {
            expect(snapshot.clues, "undo-removes-the-pending-answer").toEqual(0);
            expect(snapshot.pending.ids, "undo-restores-the-original-question")
                .toEqual([state.firstId, state.secondId]);
            expect(
                samePoint(snapshot.pending.centers[1], state.secondCenter),
                "restored-question-keeps-its-configuration"
            ).toEqual(true);
            expect(snapshot.summary, "undo-clears-the-result").toEqual(null);
            expect(snapshot.remainingText?.startsWith("100%"), "undo-restores-the-area")
                .toEqual(true);
        }
        if (step === 11) {
            expect(snapshot.pending.count, "newer-answer-was-kept").toEqual(1);
            expect(snapshot.clues, "newer-answer-is-recorded").toEqual(1);
            expect(
                samePoint(snapshot.centers[0], state.secondCenter),
                "kept-answer-still-uses-the-newer-question"
            ).toEqual(true);
        }
        if (step === 15) {
            expect(snapshot.panel, "closing-the-separate-draft-returns-to-map").toEqual(null);
            expect(snapshot.draft?.kind, "separate-draft-survives-pending-work").toEqual("radar");
            expect(snapshot.draft?.kind === "radar" && snapshot.draft.radius, "draft-radius-is-kept")
                .toEqual("3");
            expect(snapshot.pending.count, "separate-draft-does-not-join-the-queue").toEqual(1);
        }
        if (step === 16) {
            expect(snapshot.pending.count, "older-question-was-answered-last").toEqual(0);
            expect(snapshot.clues, "both-answers-are-recorded").toEqual(2);
            expect(
                samePoint(snapshot.centers[0], state.secondCenter),
                "answers-are-stored-in-answer-order-first"
            ).toEqual(true);
            expect(
                samePoint(snapshot.centers[1], state.firstCenter),
                "answers-are-stored-in-answer-order-second"
            ).toEqual(true);
            expect(snapshot.draft?.kind === "radar" && snapshot.draft.radius, "answer-keeps-the-draft")
                .toEqual("3");
            expect(snapshot.pendingIndicator, "no-indicator-without-pending").toEqual(null);
            expect(
                roughly(
                    snapshot.summary?.remainingPercent ?? null,
                    percent(snapshot.remainingText)
                ),
                "last-result-matches-the-map"
            ).toEqual(true);
        }
        if (step === 17) {
            expect(snapshot.pending.count, "reload-keeps-an-empty-queue").toEqual(0);
            expect(snapshot.clues, "reload-keeps-both-answers").toEqual(2);
            expect(snapshot.kinds, "reload-keeps-answer-order").toEqual(["radar", "radar"]);
            expect(
                samePoint(snapshot.centers[0], state.secondCenter),
                "reload-keeps-the-newer-answer-first"
            ).toEqual(true);
            expect(
                samePoint(snapshot.centers[1], state.firstCenter),
                "reload-keeps-the-older-answer-second"
            ).toEqual(true);
            expect(snapshot.draft?.kind === "radar" && snapshot.draft.radius, "reload-keeps-the-draft")
                .toEqual("3");
        }
        if (step === 18) {
            expect(snapshot.panel, "final-clue-log-opens").toEqual("clues");
            expect(snapshot.rows.length, "log-shows-both-answers").toEqual(2);
            expect(snapshot.rows.map(({ kind }) => kind), "log-keeps-answer-order")
                .toEqual(["radar", "radar"]);
        }
    },
});
