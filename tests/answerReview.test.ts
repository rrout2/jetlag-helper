import assert from "node:assert/strict";
import test from "node:test";

import type { Clue } from "../src/utils/clues.ts";
import {
    createPendingQuestion,
    type PendingQuestion,
} from "../src/utils/pendingQuestions.ts";
import type { GameArchive } from "../src/utils/gameArchives.ts";
import {
    buildAnswerLink,
    buildQuestionLink,
    createQuestionReference,
} from "../src/utils/shareLinks.ts";
import {
    isAnswerLinkHash,
    resolveAnswerReview,
} from "../src/utils/answerReview.ts";

const RADAR = {
    kind: "radar" as const,
    center: { longitude: -122.4194, latitude: 37.7749 },
    radiusMiles: 1,
};

function pending(id: string): PendingQuestion {
    return createPendingQuestion(RADAR, {
        id,
        askedAt: "2026-01-01T10:00:00.000Z",
    });
}

function archivedGame(id: string): GameArchive {
    return {
        id: "archive-1",
        archivedAt: "2026-01-02T10:00:00.000Z",
        startedAt: "2026-01-01T10:00:00.000Z",
        clueCount: 0,
        remainingFraction: 1,
        game: {
            version: 2,
            clues: [],
            pendingQuestions: [pending(id)],
        },
    };
}

test("only answer links are claimed by the narrow Seeker route", () => {
    assert.equal(isAnswerLinkHash("#answer=abc"), true);
    assert.equal(isAnswerLinkHash("#answer="), true);
    assert.equal(isAnswerLinkHash("#answer"), true);
    assert.equal(isAnswerLinkHash("#question=abc"), false);
    assert.equal(isAnswerLinkHash("#"), false);
    assert.equal(isAnswerLinkHash(""), false);
});

test("an answer link resolves only the exact awaiting reference in the active game", () => {
    const reference = createQuestionReference();
    const link = buildAnswerLink({ reference, answer: "keep" });
    const resolved = resolveAnswerReview(
        link,
        { pendingQuestions: [pending(reference)], clues: [] },
        []
    );
    assert.equal(resolved.status, "ready");
    if (resolved.status !== "ready") return;
    assert.equal(resolved.pending.id, reference);
    assert.equal(resolved.finalized.reference, reference);
    assert.equal(resolved.answer, "keep");

    // A link with the same content but another reference cannot match by content.
    const unknownLink = buildAnswerLink({
        reference: "another-ref",
        answer: "keep",
    });
    assert.equal(
        resolveAnswerReview(
            unknownLink,
            { pendingQuestions: [pending(reference)], clues: [] },
            []
        ).status,
        "unknown"
    );
});

test("recorded, retired, archived and unreadable answer links explain themselves", () => {
    const reference = "answered-ref";
    const link = buildAnswerLink({ reference, answer: "exclude" });
    const clue: Clue = {
        id: "clue-1",
        kind: "radar",
        label: "Radar",
        answer: "exclude",
        enabled: true,
        center: RADAR.center,
        radiusMiles: 1,
        reference,
    };
    const recorded = resolveAnswerReview(
        link,
        { pendingQuestions: [], clues: [clue] },
        []
    );
    assert.equal(recorded.status, "already-recorded");
    if (recorded.status === "already-recorded") {
        assert.equal(recorded.clue.id, "clue-1");
    }

    const retiredRef = "retired-ref";
    const retired = resolveAnswerReview(
        buildAnswerLink({ reference: retiredRef, answer: "keep" }),
        {
            pendingQuestions: [],
            clues: [],
            retiredQuestionRefs: [retiredRef],
        },
        []
    );
    assert.equal(retired.status, "retired");

    const archivedRef = "archived-ref";
    const wrongGame = resolveAnswerReview(
        buildAnswerLink({ reference: archivedRef, answer: "keep" }),
        { pendingQuestions: [pending("active-ref")], clues: [] },
        [archivedGame(archivedRef)]
    );
    assert.equal(wrongGame.status, "wrong-game");

    assert.equal(
        resolveAnswerReview("#answer=%%%", { pendingQuestions: [], clues: [] }, []).status,
        "unreadable"
    );
    assert.equal(
        resolveAnswerReview(
            buildQuestionLink({ reference: "question-ref", question: RADAR }),
            { pendingQuestions: [], clues: [] },
            []
        ).status,
        "invalid"
    );
});
