import assert from "node:assert/strict";
import test from "node:test";
import type { Clue } from "../src/utils/clues.ts";
import {
    ANSWER_LABELS,
    ANSWER_OPERATIONS,
    ANSWER_OPTION_LABELS,
    QUESTION_KIND_LABELS,
    clueTitle,
    isQuestionKind,
    operationLabel,
    questionTitle,
    replyLabel,
} from "../src/utils/questionLabels.ts";

test("every question type has one canonical name", () => {
    assert.deepEqual(QUESTION_KIND_LABELS, {
        radar: "Radar",
        matching: "Matching",
        thermometer: "Thermometer",
    });
    assert.equal(questionTitle({ kind: "radar" }), "Radar");
    assert.equal(questionTitle({ kind: "matching", label: " Hospitals " }), "Hospitals");
    assert.equal(questionTitle({ kind: "thermometer", label: "" }), "Thermometer");
});

test("the hider's words are shared by the pending list, result and log", () => {
    assert.deepEqual(ANSWER_LABELS.radar, {
        keep: "Yes, inside",
        exclude: "No, outside",
    });
    assert.deepEqual(ANSWER_LABELS.matching, {
        keep: "Yes, same",
        exclude: "No, different",
    });
    assert.deepEqual(ANSWER_LABELS.thermometer, {
        keep: "Hotter",
        exclude: "Colder",
    });
    assert.equal(replyLabel("matching", "exclude"), "No, different");
    assert.equal(replyLabel("thermometer", "keep"), "Hotter");
});

test("short Hider answer-option labels stay distinct from replies and operations", () => {
    assert.deepEqual(ANSWER_OPTION_LABELS, {
        radar: { keep: "Inside", exclude: "Outside" },
        matching: { keep: "Same", exclude: "Different" },
        thermometer: { keep: "Hotter", exclude: "Colder" },
    });
});

test("the geometric operation keeps its established wording per type", () => {
    assert.equal(operationLabel("radar", "keep"), "Inside");
    assert.equal(operationLabel("matching", "exclude"), "Exclude");
    assert.equal(operationLabel("thermometer", "keep"), "Keep");
    assert.deepEqual(ANSWER_OPERATIONS.radar, { keep: "Inside", exclude: "Outside" });
});

test("a clue title falls back to its kind and position", () => {
    const clue = { label: "  ", kind: "thermometer" } as Clue;
    assert.equal(clueTitle(clue, 0), "Thermometer clue 1");
    assert.equal(clueTitle({ ...clue, label: "Walk" }, 3), "Walk");
});

test("unknown kinds are rejected instead of indexing the label table", () => {
    assert.equal(isQuestionKind("matching"), true);
    assert.equal(isQuestionKind("toString"), false);
    assert.equal(isQuestionKind("volcano"), false);
    assert.equal(isQuestionKind(3), false);
});
