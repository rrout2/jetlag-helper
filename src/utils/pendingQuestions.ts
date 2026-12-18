import type { Area, Clue } from "./clues.ts";
import { isArea } from "./geoJson.ts";
import { isGeoPoint } from "./geoPoint.ts";
import { isMatchingMetadata } from "./matchingMetadata.ts";
import {
    recordQuestionAnswer,
    type AnswerRecord,
    type ConfiguredQuestion,
    type QuestionAnswer,
} from "./questionOutcome.ts";
import {
    ANSWER_LABELS,
    questionTitle,
} from "./questionLabels.ts";
import { createQuestionReference } from "./shareLinks.ts";
import { isThermometerMetadata } from "./thermometerMetadata.ts";
import { upgradeThermometerQuestion } from "./thermometerQuestion.ts";

/**
 * A configured question set aside until the hider replies. It keeps the whole
 * configuration (not just a label) so moving, reloading or opening another
 * question cannot change what was asked. Pending questions never constrain the
 * search until they are answered through the shared outcome seam.
 *
 * The type is built on `ConfiguredQuestion`, so Matching and Thermometer can
 * use the same queue without changing this module.
 */
export type PendingQuestion = {
    id: string;
    question: ConfiguredQuestion;
    /** Absolute ISO timestamp; also the pending list's chronological order. */
    askedAt: string;
};

type PendingOptions = {
    id?: string;
    askedAt?: string;
};

function isConfiguredQuestion(value: unknown): value is ConfiguredQuestion {
    const question = value as Partial<ConfiguredQuestion> | null;
    if (!question || typeof question !== "object") return false;
    if (question.label !== undefined && typeof question.label !== "string") return false;

    if (question.kind === "radar") {
        return isGeoPoint(question.center) &&
            typeof question.radiusMiles === "number" &&
            Number.isFinite(question.radiusMiles) &&
            question.radiusMiles > 0;
    }

    if (question.kind !== "matching" && question.kind !== "thermometer") return false;
    if (!isArea(question.area)) return false;
    if (question.sourceKey !== undefined && typeof question.sourceKey !== "string") return false;
    if (
        question.kind === "matching" &&
        question.matching !== undefined &&
        !isMatchingMetadata(question.matching)
    ) {
        return false;
    }
    if (
        question.kind === "thermometer" &&
        question.thermometer !== undefined &&
        !isThermometerMetadata(question.thermometer)
    ) {
        return false;
    }
    if (question.location !== undefined) {
        return typeof question.location?.label === "string" &&
            isGeoPoint(question.location.point);
    }
    return true;
}

function isTimestamp(value: unknown): value is string {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

export function isPendingQuestion(value: unknown): value is PendingQuestion {
    const pending = value as Partial<PendingQuestion> | null;
    return Boolean(
        pending &&
            typeof pending.id === "string" &&
            pending.id.length > 0 &&
            isTimestamp(pending.askedAt) &&
            isConfiguredQuestion(pending.question)
    );
}

function cloneQuestion(question: ConfiguredQuestion): ConfiguredQuestion {
    // Capture the configuration at the moment it is set aside. Later edits to
    // the form's objects must not reach the pending question.
    return structuredClone(question);
}

function chronological(pending: readonly PendingQuestion[]): PendingQuestion[] {
    return [...pending].sort((a, b) =>
        Date.parse(a.askedAt) - Date.parse(b.askedAt) || a.id.localeCompare(b.id)
    );
}

export function createPendingQuestion(
    question: ConfiguredQuestion,
    { id = createQuestionReference(), askedAt = new Date().toISOString() }: PendingOptions = {}
): PendingQuestion {
    return { id, question: cloneQuestion(question), askedAt };
}

export function addPendingQuestion(
    pending: readonly PendingQuestion[],
    question: ConfiguredQuestion,
    options?: PendingOptions
): PendingQuestion[] {
    return chronological([
        ...pending,
        createPendingQuestion(question, options),
    ]);
}

/**
 * Bring a saved awaiting question forward to the current Thermometer rule.
 * The question was never recorded, so it does not keep a legacy divider.
 */
export function upgradePendingQuestion(pending: PendingQuestion): PendingQuestion {
    const question = upgradeThermometerQuestion(pending.question);
    return question === pending.question ? pending : { ...pending, question };
}

export function removePendingQuestion(
    pending: readonly PendingQuestion[],
    id: string
): PendingQuestion[] {
    return pending.filter((question) => question.id !== id);
}

/**
 * Put a pending question back after Undo, keeping its original identity and
 * chronological position. A no-op when it is already present.
 */
export function restorePendingQuestion(
    pending: readonly PendingQuestion[],
    question: PendingQuestion
): PendingQuestion[] {
    if (pending.some(({ id }) => id === question.id)) return [...pending];
    return chronological([...pending, question]);
}

export function findPendingQuestion(
    pending: readonly PendingQuestion[],
    id: string
): PendingQuestion | null {
    return pending.find((question) => question.id === id) ?? null;
}

export type PendingAnswer = {
    pending: PendingQuestion[];
    clues: Clue[];
    record: AnswerRecord;
};

/**
 * Answer a pending question against the area that is possible now. The clue is
 * recorded through the same seam as an immediate answer, so out-of-order
 * replies still apply in answer order. Returns null for an unknown question.
 */
export function answerPendingQuestion(
    pending: readonly PendingQuestion[],
    id: string,
    clues: readonly Clue[],
    playableArea: Area,
    answer: QuestionAnswer,
    options?: { id?: string; answeredAt?: string }
): PendingAnswer | null {
    const found = findPendingQuestion(pending, id);
    if (!found) return null;
    const question = upgradePendingQuestion(found);

    const result = recordQuestionAnswer(
        question.question,
        clues,
        playableArea,
        answer,
        options
    );
    return {
        pending: removePendingQuestion(pending, id),
        clues: result.clues,
        record: result.record,
    };
}

export function pendingQuestionTitle(question: ConfiguredQuestion): string {
    return questionTitle(question);
}

/** Human-readable configuration shown in the pending list and detail panel. */
export function pendingQuestionDetail(question: ConfiguredQuestion): string {
    if (question.kind === "radar") {
        const { latitude, longitude } = question.center;
        return `${question.radiusMiles} mi · ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
    }
    if (question.location) {
        return `${question.location.label} · ${question.location.point.latitude.toFixed(5)}, ${question.location.point.longitude.toFixed(5)}`;
    }
    return question.label?.trim() || "Two fixed points";
}

export function pendingAnswerLabels(
    question: ConfiguredQuestion
): Record<QuestionAnswer, string> {
    return ANSWER_LABELS[question.kind];
}
