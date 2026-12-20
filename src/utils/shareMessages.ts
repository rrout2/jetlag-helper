import { LANDMARK_LAYERS, type MapStatusType } from "../consts/mapLayers.ts";
import type { CluePoint } from "./clues.ts";
import type { QuestionAnswer } from "./questionOutcome.ts";
import {
    QUESTION_KIND_LABELS,
    replyLabel,
    type QuestionKind,
} from "./questionLabels.ts";
import {
    answerAllowedFor,
    buildAnswerLink,
    buildQuestionLink,
    invalidShareableInput,
    type FinalizedQuestion,
    type LinkOptions,
    type QuestionContent,
} from "./shareLinks.ts";

/**
 * Readable question and answer text shared by handoff messages and panels.
 * Only explicit finalized details and the chosen answer are formatted here;
 * private Hider state never enters this module.
 */

export type QuestionDescription = {
    kind: QuestionKind;
    title: string;
    lines: string[];
    summary: string;
};

function formatCoordinate(point: CluePoint): string {
    return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}

function formatPoint(label: string, point: CluePoint): string {
    return `${label}: ${formatCoordinate(point)} (latitude, longitude)`;
}

function formatRadius(miles: number): string {
    return `Radius: ${miles} ${miles === 1 ? "mile" : "miles"}`;
}

function matchingCategoryLabel(category: MapStatusType): string {
    return LANDMARK_LAYERS.find(({ value }) => value === category)?.label ?? "Matching";
}

/** Plain-language finalized question details shared by messages and panels. */
export function describeQuestion(question: QuestionContent): QuestionDescription {
    const kind = question.kind;
    const title = QUESTION_KIND_LABELS[kind];
    let lines: string[];

    if (question.kind === "radar") {
        lines = [
            formatPoint("Center", question.center),
            formatRadius(question.radiusMiles),
        ];
    } else if (question.kind === "matching") {
        lines = [
            `Category: ${matchingCategoryLabel(question.category)}`,
            `Selected ${question.selection.type}: ${question.selection.name}`,
        ];
    } else {
        lines = [
            formatPoint("Start", question.start),
            formatPoint("Finish", question.finish),
        ];
    }

    return {
        kind,
        title,
        lines,
        summary: lines.join(" · "),
    };
}

export function buildQuestionMessage(
    finalized: FinalizedQuestion,
    options: LinkOptions = {}
): string {
    const description = describeQuestion(finalized.question);
    return [
        "Jet Lag Helper question",
        description.title,
        ...description.lines,
        "",
        `Open in Jet Lag Helper: ${buildQuestionLink(finalized, options)}`,
    ].join("\n");
}

export function buildAnswerMessage(
    question: FinalizedQuestion,
    answer: QuestionAnswer,
    options: LinkOptions = {}
): string {
    if (!answerAllowedFor(question.question.kind, answer)) {
        throw invalidShareableInput("answer");
    }
    const description = describeQuestion(question.question);
    const answerLink = buildAnswerLink(
        { reference: question.reference, answer },
        options
    );
    return [
        "Jet Lag Helper answer",
        description.title,
        ...description.lines,
        `Answer: ${replyLabel(description.kind, answer)}`,
        "",
        `Open in Jet Lag Helper: ${answerLink}`,
    ].join("\n");
}
