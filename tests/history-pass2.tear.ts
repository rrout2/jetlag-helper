import { assert, choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";

import type { Polygon } from "geojson";

import { applyQuestionEdit } from "../src/utils/clueEdits";
import { buildClueHistory } from "../src/utils/clueHistory";
import { searchAreaForClues, type Area, type Clue } from "../src/utils/clues";
import {
    addPendingQuestion,
    answerPendingQuestion,
    restorePendingQuestion,
    type PendingQuestion,
} from "../src/utils/pendingQuestions";
import {
    emptyQuestionForms,
    questionFormsForClue,
    resetQuestionForms,
    type QuestionFormsState,
} from "../src/utils/questionForms";
import {
    recordQuestionAnswer,
    undoQuestionAnswer,
    type AnswerRecord,
    type ConfiguredQuestion,
    type QuestionAnswer,
} from "../src/utils/questionOutcome";
import { thermometerQuestion } from "../src/utils/thermometerQuestion";
import { TEST_PLAYABLE_AREA } from "./playableFixture";

// A 10 x 10 degree square keeps areas exact and makes conflicts easy to reach.
function rect(west: number, south: number, east: number, north: number): Polygon {
    return {
        type: "Polygon",
        coordinates: [[
            [west, south],
            [east, south],
            [east, north],
            [west, north],
            [west, south],
        ]],
    };
}

const PLAYABLE: Area = rect(0, 0, 10, 10);

const MATCHING_VARIANTS = [
    { label: "A", area: rect(0, 0, 6, 10) },
    { label: "B", area: rect(4, 0, 10, 10) },
    { label: "C", area: rect(0, 0, 10, 4) },
    { label: "D", area: rect(2, 2, 8, 8) },
    { label: "E", area: rect(20, 20, 21, 21) },
] as const;

function matchingQuestion(variant: number): ConfiguredQuestion {
    const { area, label } = MATCHING_VARIANTS[variant];
    return { kind: "matching", area, label };
}

type ClueIdentity = {
    id: string;
    kind: Clue["kind"];
    label: string;
    answer: QuestionAnswer;
    enabled: boolean;
    answeredAt: string | undefined;
    reference: string | undefined;
    index: number;
};

function identity(clue: Clue, index: number): ClueIdentity {
    return {
        id: clue.id,
        kind: clue.kind,
        label: clue.label,
        answer: clue.answer,
        enabled: clue.enabled,
        answeredAt: clue.answeredAt,
        reference: clue.reference,
        index,
    };
}

type Action =
    | { op: "answer"; variant: number; answer: QuestionAnswer }
    | { op: "ask"; variant: number }
    | { op: "answerPending"; id: string; answer: QuestionAnswer }
    | { op: "edit"; index: number; variant: number }
    | { op: "reverse"; index: number }
    | { op: "toggle"; index: number }
    | { op: "remove"; index: number }
    | { op: "undo" };

type Reply = {
    op: Action["op"];
    ok?: boolean;
    clueId?: string;
    reference?: string | null;
    restoredPending?: string | null;
    before?: ClueIdentity;
    after?: ClueIdentity;
    removed?: ClueIdentity;
};

type HistoryApp = {
    clues: Clue[];
    pending: PendingQuestion[];
    clock: number;
    nextId: number;
    lastAnswer: {
        record: AnswerRecord;
        pendingRestore: PendingQuestion | null;
    } | null;
};

type HistorySnap = {
    clues: {
        id: string;
        kind: Clue["kind"];
        label: string;
        answer: QuestionAnswer;
        enabled: boolean;
        answeredAt: string | null;
        reference: string | null;
    }[];
    pending: { id: string; askedAt: string }[];
    history: {
        id: string;
        order: number;
        kind: Clue["kind"];
        label: string;
        answer: QuestionAnswer;
        enabled: boolean;
        answeredAt: string | null;
        eliminatedFraction: number | null;
        remainingFraction: number | null;
        conflictCause: boolean;
    }[];
    newestFirst: string[];
    remainingFraction: number | null;
    conflictClueId: string | null;
    conflictingClueIds: string[];
    searchAreaNull: boolean;
    canUndo: boolean;
};

const historyHost = host<HistoryApp, Action, Reply, HistorySnap>({
    open: () => ({
        clues: [],
        pending: [],
        clock: 0,
        nextId: 0,
        lastAnswer: null,
    }),
    act(app, action): Reply {
        const nextId = () => `id-${app.nextId++}`;
        const nextTime = () => {
            const time = new Date(
                Date.parse("2026-01-01T10:00:00.000Z") + app.clock * 1_000
            ).toISOString();
            app.clock += 1;
            return time;
        };

        if (action.op === "answer") {
            const result = recordQuestionAnswer(
                matchingQuestion(action.variant),
                app.clues,
                PLAYABLE,
                action.answer,
                { id: nextId(), answeredAt: nextTime() }
            );
            app.clues = result.clues;
            app.lastAnswer = { record: result.record, pendingRestore: null };
            return {
                op: "answer",
                ok: true,
                clueId: result.record.clueId,
                reference: null,
            };
        }

        if (action.op === "ask") {
            const id = nextId();
            const askedAt = nextTime();
            app.pending = addPendingQuestion(
                app.pending,
                matchingQuestion(action.variant),
                { id, askedAt }
            );
            return { op: "ask", ok: true, clueId: id };
        }

        if (action.op === "answerPending") {
            const found = app.pending.find(({ id }) => id === action.id);
            if (!found) return { op: "answerPending", ok: false };
            const result = answerPendingQuestion(
                app.pending,
                action.id,
                app.clues,
                PLAYABLE,
                action.answer,
                { id: nextId(), answeredAt: nextTime() }
            );
            if (!result) return { op: "answerPending", ok: false };
            app.pending = result.pending;
            app.clues = result.clues;
            app.lastAnswer = { record: result.record, pendingRestore: found };
            return {
                op: "answerPending",
                ok: true,
                clueId: result.record.clueId,
                reference: action.id,
            };
        }

        if (action.op === "edit") {
            const clue = app.clues[action.index];
            if (!clue) return { op: "edit", ok: false };
            const updated = applyQuestionEdit(
                clue,
                matchingQuestion(action.variant)
            );
            app.clues = app.clues.map((candidate, index) =>
                index === action.index ? updated : candidate
            );
            return {
                op: "edit",
                ok: true,
                before: identity(clue, action.index),
                after: identity(updated, action.index),
            };
        }

        if (action.op === "reverse") {
            const clue = app.clues[action.index];
            if (!clue) return { op: "reverse", ok: false };
            const updated = {
                ...clue,
                answer: clue.answer === "keep" ? "exclude" : "keep",
            } as Clue;
            app.clues = app.clues.map((candidate, index) =>
                index === action.index ? updated : candidate
            );
            return {
                op: "reverse",
                ok: true,
                before: identity(clue, action.index),
                after: identity(updated, action.index),
            };
        }

        if (action.op === "toggle") {
            const clue = app.clues[action.index];
            if (!clue) return { op: "toggle", ok: false };
            const updated = { ...clue, enabled: !clue.enabled } as Clue;
            app.clues = app.clues.map((candidate, index) =>
                index === action.index ? updated : candidate
            );
            return {
                op: "toggle",
                ok: true,
                before: identity(clue, action.index),
                after: identity(updated, action.index),
            };
        }

        if (action.op === "remove") {
            const clue = app.clues[action.index];
            if (!clue) return { op: "remove", ok: false };
            app.clues = app.clues.filter((_, index) => index !== action.index);
            return {
                op: "remove",
                ok: true,
                removed: identity(clue, action.index),
            };
        }

        const last = app.lastAnswer;
        if (!last) return { op: "undo", ok: false };
        const beforeIds = app.clues.map(({ id }) => id);
        app.clues = undoQuestionAnswer(app.clues, last.record);
        const undone = app.clues.length !== beforeIds.length;
        if (last.pendingRestore) {
            app.pending = restorePendingQuestion(
                app.pending,
                last.pendingRestore
            );
        }
        app.lastAnswer = null;
        return {
            op: "undo",
            ok: undone,
            clueId: last.record.clueId,
            restoredPending: last.pendingRestore?.id ?? null,
        };
    },
    observe(app) {
        const history = buildClueHistory(app.clues, PLAYABLE);
        const search = searchAreaForClues(app.clues, PLAYABLE);
        return {
            clues: app.clues.map((clue) => ({
                id: clue.id,
                kind: clue.kind,
                label: clue.label,
                answer: clue.answer,
                enabled: clue.enabled,
                answeredAt: clue.answeredAt ?? null,
                reference: clue.reference ?? null,
            })),
            pending: app.pending.map(({ id, askedAt }) => ({ id, askedAt })),
            history: history.chronological.map((entry) => ({
                id: entry.clue.id,
                order: entry.order,
                kind: entry.clue.kind,
                label: entry.clue.label,
                answer: entry.clue.answer,
                enabled: entry.clue.enabled,
                answeredAt: entry.clue.answeredAt ?? null,
                eliminatedFraction: entry.eliminatedFraction,
                remainingFraction: entry.remainingFraction,
                conflictCause: entry.conflictCause,
            })),
            newestFirst: history.newestFirst.map(({ clue }) => clue.id),
            remainingFraction: history.remainingFraction,
            conflictClueId: history.conflictClueId,
            conflictingClueIds: history.conflictingClueIds,
            searchAreaNull: search.area === null,
            canUndo: app.lastAnswer !== null,
        };
    },
});

function sameExcept(
    before: ClueIdentity,
    after: ClueIdentity,
    fields: Array<"id" | "kind" | "label" | "answer" | "enabled" | "answeredAt" | "reference">,
    name: string
) {
    for (const field of fields) {
        expect(after[field], `${name}-${field}`).toEqual(before[field]);
    }
}

type HistoryState = {
    expectPendingRestored: string | null;
    expectClueUndone: string | null;
};

export default test<Action, HistoryState, { history: typeof historyHost }>({
    id: "history-edit-undo-pass2",
    maxSteps: 12,
    hosts: { history: historyHost },
    state: (): HistoryState => ({
        expectPendingRestored: null,
        expectClueUndone: null,
    }),
    choices({ snapshots: { history: snapshot } }): Choice<Action>[] {
        const actions: Choice<Action>[] = [];
        for (let variant = 0; variant < MATCHING_VARIANTS.length; variant += 1) {
            actions.push(choice({ op: "answer", variant, answer: "keep" }, 2));
            actions.push(choice({ op: "answer", variant, answer: "exclude" }, 2));
            actions.push(choice({ op: "ask", variant }, 1));
        }
        for (const { id } of snapshot.pending) {
            actions.push(choice({ op: "answerPending", id, answer: "keep" }, 2));
            actions.push(choice({ op: "answerPending", id, answer: "exclude" }, 2));
        }
        snapshot.clues.forEach((clue, index) => {
            actions.push(choice({ op: "reverse", index }, 1));
            actions.push(choice({ op: "toggle", index }, 1));
            actions.push(choice({ op: "remove", index }, 1));
            for (let variant = 0; variant < MATCHING_VARIANTS.length; variant += 1) {
                if (MATCHING_VARIANTS[variant].label === clue.label) continue;
                actions.push(choice({ op: "edit", index, variant }, 1));
            }
        });
        if (snapshot.canUndo) actions.push(choice({ op: "undo" }, 3));
        return actions;
    },
    act(w, action) {
        if (action.op !== "undo") {
            w.state.expectPendingRestored = null;
            w.state.expectClueUndone = null;
        }
        w.hosts.history.send(action);
    },
    reply(w, sent, reply) {
        const action = sent.action;
        const result = reply as Reply;
        if (action.op === "undo" && result.ok) {
            w.state.expectClueUndone = result.clueId ?? null;
            w.state.expectPendingRestored = result.restoredPending ?? null;
        }
        if (action.op === "edit") {
            assert(result.before && result.after, "edit-reports-both-states");
            sameExcept(
                result.before,
                result.after,
                ["id", "kind", "answer", "enabled", "answeredAt", "reference"],
                "edit-keeps"
            );
            expect(result.after.label, "edit-updates-configuration")
                .toEqual(MATCHING_VARIANTS[action.variant].label);
        }
        if (action.op === "reverse") {
            assert(result.before && result.after, "reverse-reports-both-states");
            sameExcept(
                result.before,
                result.after,
                ["id", "kind", "label", "enabled", "answeredAt", "reference"],
                "reverse-keeps"
            );
            expect(result.after.answer, "reverse-flips-answer")
                .toEqual(result.before.answer === "keep" ? "exclude" : "keep");
        }
        if (action.op === "toggle") {
            assert(result.before && result.after, "toggle-reports-both-states");
            sameExcept(
                result.before,
                result.after,
                ["id", "kind", "label", "answer", "answeredAt", "reference"],
                "toggle-keeps"
            );
            expect(result.after.enabled, "toggle-flips-enabled")
                .toEqual(!result.before.enabled);
        }
        if (action.op === "answerPending") {
            expect(result.ok, "answer-pending-succeeds").toEqual(true);
            expect(result.reference, "answer-pending-keeps-reference")
                .toEqual(action.id);
        }
        if (action.op === "undo" && result.ok) {
            expect(result.clueId !== undefined, "undo-reports-removed-clue")
                .toEqual(true);
        }
    },
    check({ state, snapshots: { history: snapshot } }) {
        if (state.expectClueUndone !== null) {
            expect(
                snapshot.clues.some(({ id }) => id === state.expectClueUndone),
                "undo-removes-the-recorded-clue"
            ).toEqual(false);
        }
        if (state.expectPendingRestored !== null) {
            expect(
                snapshot.pending.some(({ id }) => id === state.expectPendingRestored),
                "undo-restores-the-answered-pending-question"
            ).toEqual(true);
        }
        const clueIds = snapshot.clues.map(({ id }) => id);
        expect(new Set(clueIds).size, "clue-ids-are-unique").toEqual(clueIds.length);
        const pendingIds = snapshot.pending.map(({ id }) => id);
        expect(new Set(pendingIds).size, "pending-ids-are-unique").toEqual(
            pendingIds.length
        );
        const pendingSet = new Set(pendingIds);
        expect(
            snapshot.clues.every(
                ({ reference }) => reference === null || !pendingSet.has(reference)
            ),
            "a-question-is-not-both-pending-and-recorded"
        ).toEqual(true);

        expect(snapshot.history.length, "history-covers-every-clue").toEqual(
            snapshot.clues.length
        );
        expect(snapshot.history.map(({ id }) => id), "history-follows-clue-order")
            .toEqual(clueIds);
        expect(snapshot.newestFirst, "newest-first-reverses-history").toEqual(
            [...snapshot.history.map(({ id }) => id)].reverse()
        );
        expect(snapshot.history.map(({ order }) => order), "history-orders-are-one-based")
            .toEqual(snapshot.history.map((_, index) => index + 1));
        expect(
            snapshot.history.every((entry, index) =>
                index === 0 ||
                (entry.answeredAt !== null &&
                    snapshot.history[index - 1].answeredAt !== null &&
                    Date.parse(snapshot.history[index - 1].answeredAt!) <=
                        Date.parse(entry.answeredAt))
            ),
            "history-is-in-answer-order"
        ).toEqual(true);

        const byId = new Map(snapshot.clues.map((clue) => [clue.id, clue]));
        expect(
            snapshot.history.every((entry) => {
                const clue = byId.get(entry.id);
                return Boolean(
                    clue &&
                    clue.kind === entry.kind &&
                    clue.label === entry.label &&
                    clue.answer === entry.answer &&
                    clue.enabled === entry.enabled &&
                    clue.answeredAt === entry.answeredAt
                );
            }),
            "history-reflects-current-clues"
        ).toEqual(true);
        expect(
            snapshot.history.every(
                (entry) =>
                    (entry.remainingFraction === null ||
                        (entry.remainingFraction >= 0 && entry.remainingFraction <= 1)) &&
                    (entry.eliminatedFraction === null ||
                        (entry.eliminatedFraction >= 0 && entry.eliminatedFraction <= 1))
            ),
            "history-fractions-stay-in-range"
        ).toEqual(true);
        expect(
            snapshot.history.every(
                (entry) => entry.enabled || entry.eliminatedFraction === null
            ),
            "disabled-clue-has-no-impact"
        ).toEqual(true);
        if (snapshot.history.length > 0) {
            expect(
                snapshot.remainingFraction,
                "overall-remaining-matches-last-history-entry"
            ).toEqual(snapshot.history[snapshot.history.length - 1].remainingFraction);
        }

        const causes = snapshot.history.filter(({ conflictCause }) => conflictCause);
        expect(causes.length <= 1, "at-most-one-conflict-cause").toEqual(true);
        expect(
            causes.length === 1,
            "conflict-cause-agrees-with-empty-search-area"
        ).toEqual(snapshot.searchAreaNull);
        if (causes.length === 1) {
            const cause = causes[0];
            expect(snapshot.conflictClueId, "history-names-the-conflict-cause")
                .toEqual(cause.id);
            expect(cause.remainingFraction, "conflict-cause-leaves-nothing").toEqual(0);
            expect(cause.eliminatedFraction, "conflict-cause-eliminates-everything")
                .toEqual(1);
            expect(
                snapshot.history
                    .filter(({ order }) => order > cause.order)
                    .every(({ remainingFraction }) => remainingFraction === 0),
                "later-clues-stay-empty"
            ).toEqual(true);
            expect(
                snapshot.history
                    .filter(({ order }) => order < cause.order)
                    .every(({ remainingFraction }) => remainingFraction !== 0),
                "no-earlier-clue-emptied-the-area"
            ).toEqual(true);
        } else {
            expect(snapshot.conflictClueId, "no-conflict-without-empty-area").toEqual(null);
            expect(snapshot.conflictingClueIds, "no-conflicting-ids-without-conflict")
                .toEqual([]);
        }
        const conflicting = snapshot.conflictingClueIds;
        expect(new Set(conflicting).size, "conflicting-ids-are-unique").toEqual(
            conflicting.length
        );
        expect(
            conflicting.every((id) => {
                const clue = byId.get(id);
                return clue !== undefined && clue.enabled;
            }),
            "conflicting-ids-are-enabled-clues"
        ).toEqual(true);
    },
});

// ---------------------------------------------------------------------------
// Editor lifecycle: opening the editor must select the clue's own recorded
// answer so the map preview matches the clue being corrected.
// ---------------------------------------------------------------------------

const PREVIEW_ANSWERS: QuestionAnswer[] = ["keep", "exclude"];
const PREVIEW_KINDS = ["radar", "matching", "thermometer"] as const;

function previewQuestion(kind: (typeof PREVIEW_KINDS)[number]): ConfiguredQuestion {
    if (kind === "radar") {
        return {
            kind: "radar",
            center: { longitude: -122.4194, latitude: 37.7749 },
            radiusMiles: 1,
            label: "Radar",
        };
    }
    if (kind === "matching") {
        return {
            kind: "matching",
            area: rect(-122.5, 37.7, -122.3, 37.85),
            label: "Match",
        };
    }
    const question = thermometerQuestion(
        { longitude: -122.49, latitude: 37.72 },
        { longitude: -122.37, latitude: 37.81 },
        1
    );
    if (!question) throw new Error("thermometer fixture must be valid");
    return question;
}

type PreviewAction =
    | { op: "answer"; kind: (typeof PREVIEW_KINDS)[number]; answer: QuestionAnswer }
    | { op: "openEditor"; index: number }
    | { op: "closeEditor" };

type PreviewReply = { op: PreviewAction["op"]; clueId?: string };

type PreviewApp = {
    clues: Clue[];
    forms: QuestionFormsState;
    openClueId: string | null;
    clock: number;
    nextId: number;
};

type PreviewSnap = {
    clues: { id: string; kind: Clue["kind"]; answer: QuestionAnswer }[];
    openClueId: string | null;
    openAnswer: QuestionAnswer | null;
    editorPreviewAnswer: QuestionAnswer | null;
};

const previewHost = host<PreviewApp, PreviewAction, PreviewReply, PreviewSnap>({
    open: () => ({
        clues: [],
        forms: emptyQuestionForms(),
        openClueId: null,
        clock: 0,
        nextId: 0,
    }),
    act(app, action): PreviewReply {
        if (action.op === "answer") {
            const answeredAt = new Date(
                Date.parse("2026-01-01T10:00:00.000Z") + app.clock * 1_000
            ).toISOString();
            app.clock += 1;
            const result = recordQuestionAnswer(
                previewQuestion(action.kind),
                app.clues,
                TEST_PLAYABLE_AREA,
                action.answer,
                { id: `clue-${app.nextId++}`, answeredAt }
            );
            app.clues = result.clues;
            // Recording an answer leaves the shared editor, just as it leaves
            // the question workspace, so a stale preview cannot stay open.
            app.openClueId = null;
            app.forms = resetQuestionForms();
            return { op: "answer", clueId: result.record.clueId };
        }
        if (action.op === "openEditor") {
            const clue = app.clues[action.index];
            if (!clue) return { op: "openEditor" };
            app.openClueId = clue.id;
            app.forms = questionFormsForClue(app.forms, clue);
            return { op: "openEditor", clueId: clue.id };
        }
        app.openClueId = null;
        app.forms = resetQuestionForms();
        return { op: "closeEditor" };
    },
    observe(app) {
        const open = app.clues.find(({ id }) => id === app.openClueId) ?? null;
        const previewAnswer = open === null
            ? null
            : open.kind === "radar"
                ? app.forms.radarPreviewAnswer
                : open.kind === "matching"
                    ? app.forms.matchingPreviewAnswer
                    : app.forms.thermometerPreviewAnswer;
        return {
            clues: app.clues.map(({ id, kind, answer }) => ({ id, kind, answer })),
            openClueId: app.openClueId,
            openAnswer: open?.answer ?? null,
            editorPreviewAnswer: previewAnswer,
        };
    },
});

export const editPreviewModel = test<
    PreviewAction,
    undefined,
    { preview: typeof previewHost }
>({
    id: "clue-edit-preview-pass2",
    maxSteps: 5,
    hosts: { preview: previewHost },
    choices({ snapshots: { preview: snapshot } }): Choice<PreviewAction>[] {
        const actions: Choice<PreviewAction>[] = [];
        for (const kind of PREVIEW_KINDS) {
            for (const answer of PREVIEW_ANSWERS) {
                actions.push(choice({ op: "answer", kind, answer }, 2));
            }
        }
        snapshot.clues.forEach((_, index) => {
            actions.push(choice({ op: "openEditor", index }, 2));
        });
        if (snapshot.openClueId !== null) {
            actions.push(choice({ op: "closeEditor" }, 1));
        }
        return actions;
    },
    act({ hosts }, action) {
        hosts.preview.send(action);
    },
    check({ snapshots: { preview: snapshot } }) {
        if (snapshot.openClueId === null) return;
        expect(snapshot.openClueId, "editor-opens-the-selected-clue").toEqual(
            snapshot.clues.find((clue) => clue.id === snapshot.openClueId)?.id ?? null
        );
        expect(
            snapshot.editorPreviewAnswer,
            "editor-preview-matches-recorded-answer"
        ).toEqual(snapshot.openAnswer);
    },
});
