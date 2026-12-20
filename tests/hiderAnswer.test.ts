import assert from "node:assert/strict";
import test from "node:test";

import {
    confirmHiderAnswer,
    createHiderAnswerState,
    hiderAnswerApproval,
    selectHiderAnswer,
} from "../src/utils/hiderAnswer.ts";
import { buildAnswerMessage } from "../src/utils/shareMessages.ts";
import {
    parseAnswerLink,
    type FinalizedQuestion,
} from "../src/utils/shareLinks.ts";

const QUESTION: FinalizedQuestion = {
    reference: "ref-answer-state",
    question: {
        kind: "radar",
        center: { longitude: -122.43, latitude: 37.76 },
        radiusMiles: 1.5,
    },
};

test("selecting an answer never confirms it", () => {
    const state = selectHiderAnswer(createHiderAnswerState(), "keep");
    assert.equal(state.selected, "keep");
    assert.equal(state.confirmed, null);
    assert.equal(hiderAnswerApproval(state, QUESTION.reference), null);
});

test("confirm answer approves only the displayed answer for this reference", () => {
    const selected = selectHiderAnswer(createHiderAnswerState(), "exclude");
    const confirmed = confirmHiderAnswer(selected, QUESTION.reference);
    assert.deepEqual(confirmed.confirmed, {
        reference: QUESTION.reference,
        answer: "exclude",
    });
    assert.deepEqual(hiderAnswerApproval(confirmed, QUESTION.reference), {
        reference: QUESTION.reference,
        answer: "exclude",
    });
    assert.equal(hiderAnswerApproval(confirmed, "another-reference"), null);
});

test("changing the option invalidates approval until the revision is confirmed", () => {
    const confirmed = confirmHiderAnswer(
        selectHiderAnswer(createHiderAnswerState(), "keep"),
        QUESTION.reference
    );
    const revised = selectHiderAnswer(confirmed, "exclude");
    assert.equal(revised.selected, "exclude");
    assert.equal(revised.confirmed, null);
    assert.equal(hiderAnswerApproval(revised, QUESTION.reference), null);

    const reconfirmed = confirmHiderAnswer(revised, QUESTION.reference);
    assert.deepEqual(reconfirmed.confirmed, {
        reference: QUESTION.reference,
        answer: "exclude",
    });
});

test("confirming without a selection is a no-op and selection is immutable", () => {
    const initial = createHiderAnswerState();
    assert.equal(confirmHiderAnswer(initial, QUESTION.reference), initial);
    const selected = selectHiderAnswer(initial, "keep");
    assert.equal(initial.selected, null);
    assert.equal(selectHiderAnswer(selected, "keep"), selected);
});

test("a corrected reply reuses the same question reference and shares no private state", () => {
    const confirmed = confirmHiderAnswer(
        selectHiderAnswer(createHiderAnswerState(), "exclude"),
        QUESTION.reference
    );
    const approval = hiderAnswerApproval(confirmed, QUESTION.reference);
    assert.ok(approval);
    const message = buildAnswerMessage(
        QUESTION,
        approval.answer,
        { baseUrl: "/jetlag-helper/" }
    );
    assert.ok(message.includes("Answer: No, outside"));
    const link = message.split("Open in Jet Lag Helper: ")[1]?.trim();
    assert.ok(link);
    const parsed = parseAnswerLink(link);
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    assert.deepEqual(parsed.link, {
        type: "answer",
        reference: QUESTION.reference,
        answer: "exclude",
    });
    const encoded = link.split("#answer=")[1] ?? "";
    const payload = JSON.parse(
        new TextDecoder().decode(
            Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
        )
    ) as Record<string, unknown>;
    assert.deepEqual(Object.keys(payload).sort(), ["answer", "reference", "version"]);
    assert.equal(message.includes("Hider"), false);
});
