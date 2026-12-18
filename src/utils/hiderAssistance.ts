import type { Area, CluePoint } from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";
import {
    evaluateMatchingAssistance,
    type MatchingAssistance,
    type MatchingSuggestion,
} from "./matchingAssistance.ts";
import type { MatchingMapData } from "./matchingData.ts";
import type { QuestionAnswer } from "./questionOutcome.ts";
import type { QuestionKind } from "./questionLabels.ts";
import {
    parseRadarQuestion,
    radarMapGeometry,
    suggestRadarAnswer,
    type RadarMapGeometry,
} from "./radarQuestion.ts";
import type { QuestionContent } from "./shareLinks.ts";
import {
    thermometerAnswerForPoint,
    thermometerSides,
    type ThermometerSides,
} from "./thermometerQuestion.ts";

/**
 * Hider view model for one finalized question.
 *
 * This is a thin presentation mapping over the shared Radar, Matching and
 * Thermometer helpers: it never recomputes distances or revisions, and its
 * output contains no Hider pin coordinates or intermediate measurements.
 */

export type HiderAnswerOption = {
    answer: QuestionAnswer;
    label: string;
};

const ANSWER_OPTIONS: Record<QuestionKind, readonly HiderAnswerOption[]> = {
    radar: [
        { answer: "keep", label: "Inside" },
        { answer: "exclude", label: "Outside" },
    ],
    matching: [
        { answer: "keep", label: "Same" },
        { answer: "exclude", label: "Different" },
    ],
    thermometer: [
        { answer: "keep", label: "Hotter" },
        { answer: "exclude", label: "Colder" },
    ],
};

export function hiderAnswerOptions(kind: QuestionKind): readonly HiderAnswerOption[] {
    return ANSWER_OPTIONS[kind];
}

export function hiderAnswerLabel(kind: QuestionKind, answer: QuestionAnswer): string {
    return ANSWER_OPTIONS[kind].find((option) => option.answer === answer)?.label ??
        answer;
}

function hiderSuggestionLabel(
    kind: QuestionKind,
    answer: QuestionAnswer | null
): string | null {
    return answer === null ? null : hiderAnswerLabel(kind, answer);
}

export type HiderAssistance =
    | {
          kind: "radar";
          suggestion: QuestionAnswer | null;
          suggestionLabel: string | null;
          explanation: string | null;
          geometry: RadarMapGeometry | null;
      }
    | {
          kind: "matching";
          suggestion: QuestionAnswer | null;
          suggestionLabel: string | null;
          explanation: string | null;
          assistance: MatchingAssistance;
      }
    | {
          kind: "thermometer";
          suggestion: QuestionAnswer | null;
          suggestionLabel: string | null;
          explanation: string | null;
          sides: ThermometerSides | null;
      };

function radarAssistance(
    question: Extract<QuestionContent, { kind: "radar" }>,
    hiderPoint: CluePoint | null,
    playableArea: Area | null
): HiderAssistance {
    const parsed = parseRadarQuestion(question);
    const geometry = parsed && playableArea
        ? radarMapGeometry(parsed, playableArea)
        : null;
    const result = suggestRadarAnswer(question, hiderPoint);
    if (result.status === "suggested") {
        return {
            kind: "radar",
            suggestion: result.answer,
            suggestionLabel: hiderSuggestionLabel("radar", result.answer),
            explanation: null,
            geometry,
        };
    }
    return {
        kind: "radar",
        suggestion: null,
        suggestionLabel: null,
        explanation: result.reason === "no-pin"
            ? "Add and confirm your Hider location to get a Radar suggestion. You can still choose Inside or Outside manually."
            : "This Radar question can’t be compared. Choose Inside or Outside manually.",
        geometry,
    };
}

function matchingAnswer(
    suggestion: MatchingSuggestion | null
): QuestionAnswer | null {
    if (suggestion === "same") return "keep";
    if (suggestion === "different") return "exclude";
    return null;
}

function matchingAssistance(
    question: Extract<QuestionContent, { kind: "matching" }>,
    hiderPoint: CluePoint | null,
    mapData: MatchingMapData | null | undefined
): HiderAssistance {
    const assistance = evaluateMatchingAssistance({
        category: question.category,
        sourceKey: question.selection.id,
        label: question.selection.name,
        questionRevision: question.revision,
        mapData: mapData ?? {},
        hiderPoint,
    });
    const suggestion = matchingAnswer(assistance.suggestion);
    return {
        kind: "matching",
        suggestion,
        suggestionLabel: hiderSuggestionLabel("matching", suggestion),
        explanation: assistance.explanation,
        assistance,
    };
}

function thermometerAssistance(
    question: Extract<QuestionContent, { kind: "thermometer" }>,
    hiderPoint: CluePoint | null
): HiderAssistance {
    const sides = thermometerSides(question.start, question.finish);
    const base = {
        kind: "thermometer" as const,
        sides,
    };
    if (!sides) {
        return {
            ...base,
            suggestion: null,
            suggestionLabel: null,
            explanation:
                "This Thermometer question can’t be compared. Choose Hotter or Colder manually.",
        };
    }
    if (hiderPoint === null || !isGeoPoint(hiderPoint)) {
        return {
            ...base,
            suggestion: null,
            suggestionLabel: null,
            explanation:
                "Add and confirm your Hider location to get a Thermometer suggestion. You can still choose Hotter or Colder manually.",
        };
    }
    const answer = thermometerAnswerForPoint(
        question.start,
        question.finish,
        hiderPoint
    );
    if (answer === null) {
        return {
            ...base,
            suggestion: null,
            suggestionLabel: null,
            explanation:
                "Your confirmed Hider location is equally distant from both endpoints. Choose Hotter or Colder manually.",
        };
    }
    return {
        ...base,
        suggestion: answer,
        suggestionLabel: hiderSuggestionLabel("thermometer", answer),
        explanation: answer === "keep"
            ? "Your confirmed Hider location is nearer the finish."
            : "Your confirmed Hider location is nearer the start.",
    };
}

export function hiderAssistanceFor(
    question: QuestionContent,
    hiderPoint: CluePoint | null | undefined,
    mapData: MatchingMapData | null | undefined,
    playableArea: Area | null
): HiderAssistance {
    const point = hiderPoint !== null && hiderPoint !== undefined && isGeoPoint(hiderPoint)
        ? hiderPoint
        : null;
    if (question.kind === "radar") {
        return radarAssistance(question, point, playableArea);
    }
    if (question.kind === "matching") {
        return matchingAssistance(question, point, mapData);
    }
    return thermometerAssistance(question, point);
}
