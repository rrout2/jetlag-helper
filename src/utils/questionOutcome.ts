import {
    areaFraction,
    remainingFraction,
    searchAreaForClues,
    type Area,
    type Clue,
    type CluePoint,
} from "./clues.ts";
import {
    matchingMetadataForClue,
    type MatchingMetadata,
} from "./matchingMetadata.ts";
import { QUESTION_KIND_LABELS } from "./questionLabels.ts";
import type { ThermometerMetadata } from "./thermometerMetadata.ts";
import { upgradeThermometerQuestion } from "./thermometerQuestion.ts";

/**
 * A question before it becomes a clue. Radar keeps its center and radius so a
 * live circle can be drawn; every other type already carries its geographic
 * region. Pending questions and map popups reuse this shape instead of
 * duplicating deduction rules per panel.
 */
export type ConfiguredQuestion =
    | {
          kind: "radar";
          center: CluePoint;
          radiusMiles: number;
          label?: string;
      }
    | {
          kind: "matching";
          area: Area;
          label?: string;
          sourceKey?: string;
          location?: { point: CluePoint; label: string };
          /** The category and occurrence, kept so edits and pending reopen exactly. */
          matching?: MatchingMetadata;
      }
    | {
          kind: "thermometer";
          area: Area;
          label?: string;
          sourceKey?: string;
          location?: { point: CluePoint; label: string };
          /** The endpoints and target, kept so a recorded clue can be corrected. */
          thermometer?: ThermometerMetadata;
      };

export type QuestionAnswer = Clue["answer"];

export type OutcomePreview = {
    answer: QuestionAnswer;
    /** The possible area after this answer, or null when nothing remains. */
    area: Area | null;
    /** Share of the current possible area that survives. */
    fractionOfCurrent: number | null;
    /** Share of the original playable area that survives. */
    fractionOfCity: number | null;
    /** True when this answer would leave no possible area. */
    conflict: boolean;
};

export type QuestionPreview = {
    current: {
        area: Area | null;
        fractionOfCity: number | null;
    };
    keep: OutcomePreview;
    exclude: OutcomePreview;
};

export type AnswerRecord = {
    clueId: string;
    question: ConfiguredQuestion;
    answer: QuestionAnswer;
    /** Share of the immediately preceding possible area that was removed. */
    eliminatedFraction: number | null;
    /** Share of the original playable area still possible after the answer. */
    remainingFraction: number | null;
    conflict: boolean;
};

/** Convert a configured question into the clue that will constrain the game. */
export function clueFromQuestion(
    question: ConfiguredQuestion,
    id: string,
    answeredAt: string,
    answer: QuestionAnswer
): Clue {
    const base = {
        id,
        label: question.label?.trim() || QUESTION_KIND_LABELS[question.kind],
        answer,
        enabled: true,
        answeredAt,
    };

    if (question.kind === "radar") {
        return {
            ...base,
            kind: "radar",
            center: question.center,
            radiusMiles: question.radiusMiles,
        };
    }

    if (question.kind === "matching") {
        return {
            ...base,
            kind: "matching",
            area: question.area,
            sourceKey: question.sourceKey,
            location: question.location,
            matching: question.matching
                ? matchingMetadataForClue(question.matching)
                : undefined,
        };
    }

    return {
        ...base,
        kind: "thermometer",
        area: question.area,
        sourceKey: question.sourceKey,
        location: question.location,
        thermometer: question.thermometer,
    };
}

function outcomeFor(
    question: ConfiguredQuestion,
    clues: readonly Clue[],
    playableArea: Area,
    currentArea: Area | null,
    answer: QuestionAnswer
): OutcomePreview {
    const clue = clueFromQuestion(
        question,
        `preview-${answer}`,
        new Date(0).toISOString(),
        answer
    );
    // Replaying every clue, including the candidate, is the same deduction the
    // map and clue log use after recording. Previews cannot drift from answers.
    const next = searchAreaForClues([...clues, clue], playableArea).area;
    const fractionOfCurrent = currentArea === null
        ? null
        : next === null
            ? 0
            : areaFraction(currentArea, next);
    return {
        answer,
        area: next,
        fractionOfCurrent,
        // An answer can only empty an area if there was one to begin with.
        // Collapsing to zero is known; a pre-existing empty area is unknown.
        fractionOfCity: next === null
            ? currentArea === null ? null : 0
            : remainingFraction(playableArea, next),
        conflict: next === null,
    };
}

/**
 * Preview both possible answers against the area that is currently possible.
 * Percentages use the current possible area as their denominator, so moving
 * from 40% to 10% of the city previews as 25% remaining.
 */
export function previewQuestionOutcomes(
    question: ConfiguredQuestion,
    clues: readonly Clue[],
    playableArea: Area
): QuestionPreview {
    const currentArea = searchAreaForClues(clues, playableArea).area;
    return {
        current: {
            area: currentArea,
            fractionOfCity: remainingFraction(playableArea, currentArea),
        },
        keep: outcomeFor(question, clues, playableArea, currentArea, "keep"),
        exclude: outcomeFor(question, clues, playableArea, currentArea, "exclude"),
    };
}

/**
 * Record an answer as a clue. The record keeps the configured question so a
 * pending-question flow can restore it on Undo and the summary can report the
 * impact without recomputing the previous game state.
 */
export function recordQuestionAnswer(
    inputQuestion: ConfiguredQuestion,
    clues: readonly Clue[],
    playableArea: Area,
    answer: QuestionAnswer,
    {
        id = crypto.randomUUID(),
        answeredAt = new Date().toISOString(),
        reference,
    }: { id?: string; answeredAt?: string; reference?: string } = {}
): { clues: Clue[]; record: AnswerRecord } {
    const question = upgradeThermometerQuestion(inputQuestion);
    const preview = previewQuestionOutcomes(question, clues, playableArea);
    const outcome = preview[answer];
    const baseClue = clueFromQuestion(question, id, answeredAt, answer);
    const clue: Clue = reference === undefined
        ? baseClue
        : { ...baseClue, reference };

    return {
        clues: [...clues, clue],
        record: {
            clueId: clue.id,
            question,
            answer,
            eliminatedFraction: outcome.fractionOfCurrent === null
                ? null
                : 1 - outcome.fractionOfCurrent,
            remainingFraction: outcome.fractionOfCity,
            conflict: outcome.conflict,
        },
    };
}

/** Remove a recorded answer, restoring every earlier deduction. */
export function undoQuestionAnswer(
    clues: readonly Clue[],
    record: AnswerRecord
): Clue[] {
    return clues.filter((clue) => clue.id !== record.clueId);
}
