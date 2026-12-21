import { assert, choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";

import type { Polygon } from "geojson";

import type { Area, Clue } from "../src/utils/clues";
import {
    addPendingQuestion,
    answerPendingQuestion,
    isPendingQuestion,
    pendingFinalizedQuestion,
    removePendingQuestion,
    replacePendingQuestion,
    restorePendingQuestion,
    type PendingQuestion,
} from "../src/utils/pendingQuestions";
import type { ConfiguredQuestion } from "../src/utils/questionOutcome";

function rect(west: number, south: number, east: number, north: number): Polygon {
    return {
        type: "Polygon",
        coordinates: [
            [
                [west, south],
                [east, south],
                [east, north],
                [west, north],
                [west, south],
            ],
        ],
    };
}

const PLAYABLE: Area = rect(0, 0, 10, 10);

function radar(label: string, radiusMiles = 1): ConfiguredQuestion {
    return { kind: "radar", center: { longitude: 2, latitude: 5 }, radiusMiles, label };
}

type Action =
    | { op: "add"; id: string; at: string }
    | { op: "import"; id: string; at: string }
    | { op: "replace"; oldId: string; newId: string; at: string }
    | { op: "remove"; id: string }
    | { op: "undo"; id: string }
    | { op: "answer"; id: string; answer: "keep" | "exclude" };

type Reply =
    | { ok: true; op: "replace"; replacementId: string }
    | { ok: true; op: "answer"; clueReference: string | null }
    | { ok: false; op: Action["op"] };

type Archived = { pending: PendingQuestion; clueId: string | null };

type PendingApp = {
    pending: PendingQuestion[];
    clues: Clue[];
    archive: Record<string, Archived>;
};

type Entry = {
    id: string;
    kind: string;
    label: string | null;
    radiusMiles: number | null;
    askedAt: string;
    valid: boolean;
    finalizedKind: string | null;
};

type Snap = {
    entries: Entry[];
    clueReferences: Array<string | null>;
};

const appHost = host<PendingApp, Action, Reply, Snap>({
    open: () => ({ pending: [], clues: [], archive: {} }),
    act(app, action): Reply {
        if (action.op === "add") {
            app.pending = addPendingQuestion(app.pending, radar(action.id + ":" + action.at), {
                id: action.id,
                askedAt: action.at,
            });
            return { ok: false, op: "add" };
        }
        if (action.op === "import") {
            const finalized = {
                reference: action.id,
                question: {
                    kind: "matching" as const,
                    category: 5,
                    selection: { type: "district" as const, id: "district-9", name: "District 9" },
                    revision: null,
                },
            };
            app.pending = addPendingQuestion(
                app.pending,
                radar("import:" + action.id),
                { id: action.id, askedAt: action.at, finalized }
            );
            return { ok: false, op: "import" };
        }
        if (action.op === "replace") {
            const result = replacePendingQuestion(
                app.pending,
                action.oldId,
                radar(action.newId + ":" + action.at),
                { id: action.newId, askedAt: action.at }
            );
            if (!result) return { ok: false, op: "replace" };
            app.pending = result.pending;
            return { ok: true, op: "replace", replacementId: result.replacement.id };
        }
        if (action.op === "remove") {
            const found = app.pending.find(({ id }) => id === action.id);
            app.pending = removePendingQuestion(app.pending, action.id);
            if (found) app.archive[action.id] = { pending: found, clueId: null };
            return { ok: Boolean(found), op: "remove" };
        }
        if (action.op === "undo") {
            const archived = app.archive[action.id];
            if (!archived) return { ok: false, op: "undo" };
            if (archived.clueId !== null) {
                app.clues = app.clues.filter(({ id }) => id !== archived.clueId);
            }
            app.pending = restorePendingQuestion(app.pending, archived.pending);
            return { ok: true, op: "undo" };
        }
        const found = app.pending.find(({ id }) => id === action.id);
        if (!found) return { ok: false, op: "answer" };
        const result = answerPendingQuestion(
            app.pending,
            action.id,
            app.clues,
            PLAYABLE,
            action.answer,
            {
                id: "clue-" + action.id + "-" + app.clues.length,
                answeredAt: "2026-01-01T11:00:00.000Z",
            }
        );
        if (!result) return { ok: false, op: "answer" };
        const clue = result.clues[result.clues.length - 1];
        app.pending = result.pending;
        app.clues = result.clues;
        app.archive[action.id] = { pending: found, clueId: clue.id };
        return { ok: true, op: "answer", clueReference: clue.reference ?? null };
    },
    observe: (app) => ({
        entries: app.pending.map((pending) => ({
            id: pending.id,
            kind: pending.question.kind,
            label: pending.question.kind === "radar" ? pending.question.label ?? null : null,
            radiusMiles:
                pending.question.kind === "radar" ? pending.question.radiusMiles : null,
            askedAt: pending.askedAt,
            valid: isPendingQuestion(pending),
            finalizedKind: pendingFinalizedQuestion(pending)?.question.kind ?? null,
        })),
        clueReferences: app.clues.map((clue) => clue.reference ?? null),
    }),
});

const IDS = ["a", "b", "c"];
const TIMES = [
    "2026-01-01T10:00:00.000Z",
    "2026-01-01T10:01:00.000Z",
    "2026-01-01T10:02:00.000Z",
];

export default test<Action, undefined, { pending: typeof appHost }>({
    id: "pending-pass2",
    maxSteps: 8,
    hosts: { pending: appHost },
    choices(): Choice<Action>[] {
        const actions: Action[] = [];
        for (const id of IDS) {
            for (const at of TIMES) {
                actions.push({ op: "add", id, at });
                actions.push({ op: "import", id, at });
            }
            actions.push({ op: "remove", id });
            actions.push({ op: "undo", id });
            actions.push({ op: "answer", id, answer: "keep" });
            actions.push({ op: "answer", id, answer: "exclude" });
            for (const newId of IDS) {
                for (const at of TIMES) {
                    actions.push({ op: "replace", oldId: id, newId, at });
                }
            }
        }
        return actions.map((action) => choice(action));
    },
    act({ hosts }, action) {
        hosts.pending.send(action);
    },
    reply(w, sent, reply) {
        if (sent.action.op === "replace" && reply.ok) {
            assert(
                (reply as { replacementId: string }).replacementId !== sent.action.oldId,
                "replace-uses-a-new-reference",
                sent.action.oldId + " was reused as its own replacement reference"
            );
        }
        if (sent.action.op === "answer" && reply.ok) {
            expect(
                (reply as { clueReference: string | null }).clueReference,
                "answer-records-the-pending-reference"
            ).toEqual(sent.action.id);
        }
    },
    check({ snapshots: { pending: snapshot } }) {
        const ids = snapshot.entries.map(({ id }) => id);
        expect(new Set(ids).size, "pending-ids-are-unique").toEqual(ids.length);
        expect(
            snapshot.entries.every(({ valid }) => valid),
            "every-pending-question-is-valid"
        ).toEqual(true);
        expect(
            snapshot.entries.every(
                ({ finalizedKind, kind }) => finalizedKind === null || finalizedKind === kind
            ),
            "frozen-payload-matches-question-kind"
        ).toEqual(true);
        expect(
            snapshot.entries.every(
                (entry, index) =>
                    index === 0 ||
                    Date.parse(snapshot.entries[index - 1].askedAt) <= Date.parse(entry.askedAt)
            ),
            "pending-list-is-chronological"
        ).toEqual(true);
        const references = snapshot.clueReferences.filter(
            (reference): reference is string => reference !== null
        );
        expect(new Set(references).size, "clue-references-are-unique").toEqual(
            references.length
        );
    },
});
