import type { Clue } from "./clues.ts";

/**
 * The one place that maps a question kind to user-facing words.
 *
 * Radar, Matching and Thermometer share a queue, a result summary and a clue
 * log. Keeping their names and answer wording here stops each surface from
 * growing its own `switch` and drifting apart.
 */

export type QuestionKind = Clue["kind"];

export const QUESTION_KIND_LABELS: Record<QuestionKind, string> = {
    radar: "Radar",
    matching: "Matching",
    thermometer: "Thermometer",
};

type AnswerWords = Record<"keep" | "exclude", string>;

/** The hider's own words, as opposed to the geometric operation. */
export const ANSWER_LABELS: Record<QuestionKind, AnswerWords> = {
    radar: { keep: "Yes, inside", exclude: "No, outside" },
    matching: { keep: "Yes, same", exclude: "No, different" },
    thermometer: { keep: "Hotter", exclude: "Colder" },
};

/** Short Hider answer-option labels, distinct from reply and clue wording. */
export const ANSWER_OPTION_LABELS: Record<QuestionKind, AnswerWords> = {
    radar: { keep: "Inside", exclude: "Outside" },
    matching: { keep: "Same", exclude: "Different" },
    thermometer: { keep: "Hotter", exclude: "Colder" },
};

/** The operation a clue keeps, matching the established clue-log wording. */
export const ANSWER_OPERATIONS: Record<QuestionKind, AnswerWords> = {
    radar: { keep: "Inside", exclude: "Outside" },
    matching: { keep: "Keep", exclude: "Exclude" },
    thermometer: { keep: "Keep", exclude: "Exclude" },
};

export function isQuestionKind(value: unknown): value is QuestionKind {
    return typeof value === "string" && Object.hasOwn(QUESTION_KIND_LABELS, value);
}

export function replyLabel(
    kind: QuestionKind,
    answer: "keep" | "exclude"
): string {
    return ANSWER_LABELS[kind][answer];
}

export function operationLabel(
    kind: QuestionKind,
    answer: "keep" | "exclude"
): string {
    return ANSWER_OPERATIONS[kind][answer];
}

/** A configured question's display name, falling back to its kind. */
export function questionTitle(question: {
    kind: QuestionKind;
    label?: string;
}): string {
    return question.label?.trim() || QUESTION_KIND_LABELS[question.kind];
}

/** A recorded clue's display name, falling back to kind and position. */
export function clueTitle(
    clue: { kind: QuestionKind; label: string },
    index: number
): string {
    return clue.label.trim() ||
        `${QUESTION_KIND_LABELS[clue.kind]} clue ${index + 1}`;
}
