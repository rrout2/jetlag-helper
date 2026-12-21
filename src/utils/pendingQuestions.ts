import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import type { Area, Clue, CluePoint } from "./clues.ts";
import { isArea } from "./geoJson.ts";
import { isGeoPoint } from "./geoPoint.ts";
import { isLandmarkLayer } from "./landmarkLayers.ts";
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
import {
    createQuestionReference,
    isFinalizedQuestion,
    matchingQuestionContent,
    type FinalizedQuestion,
    type MatchingQuestionContent,
    type QuestionContent,
    type QuestionReference,
} from "./shareLinks.ts";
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
    /**
     * Frozen shareable payload captured when the question was finalized. Older
     * saves lack it and derive the same payload from their id and configuration.
     */
    finalized?: FinalizedQuestion;
};

type PendingOptions = {
    id?: string;
    askedAt?: string;
    finalized?: FinalizedQuestion;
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

function sameCluePoint(a: CluePoint, b: CluePoint): boolean {
    return a.longitude === b.longitude && a.latitude === b.latitude;
}

function sameQuestionContent(a: QuestionContent, b: QuestionContent): boolean {
    if (a.kind !== b.kind) return false;
    if (a.kind === "radar" && b.kind === "radar") {
        return a.radiusMiles === b.radiusMiles && sameCluePoint(a.center, b.center);
    }
    if (a.kind === "matching" && b.kind === "matching") {
        return a.category === b.category &&
            a.selection.type === b.selection.type &&
            a.selection.id === b.selection.id &&
            a.selection.name === b.selection.name &&
            a.revision === b.revision;
    }
    if (a.kind === "thermometer" && b.kind === "thermometer") {
        return sameCluePoint(a.start, b.start) && sameCluePoint(a.finish, b.finish);
    }
    return false;
}

function finalizedMatchesQuestion(
    finalized: unknown,
    question: ConfiguredQuestion,
    reference: string
): finalized is FinalizedQuestion {
    if (!isFinalizedQuestion(finalized) || finalized.reference !== reference) {
        return false;
    }
    const canonical = finalizeConfiguredQuestion(question, reference);
    return canonical !== null &&
        sameQuestionContent(finalized.question, canonical.question);
}

export function isPendingQuestion(value: unknown): value is PendingQuestion {
    const pending = value as Partial<PendingQuestion> | null;
    if (
        !pending ||
        typeof pending.id !== "string" ||
        pending.id.length === 0 ||
        !isTimestamp(pending.askedAt) ||
        !isConfiguredQuestion(pending.question)
    ) {
        return false;
    }
    if (pending.finalized !== undefined) {
        return finalizedMatchesQuestion(
            pending.finalized,
            pending.question,
            pending.id
        );
    }
    return true;
}

function clonePoint(point: CluePoint): CluePoint {
    return { longitude: point.longitude, latitude: point.latitude };
}

function inferMatchingCategory(sourceKey: string): MapStatusType | null {
    if (/^district-[1-9]\d*$/.test(sourceKey)) {
        return MapStatus.SUPERVISOR_DISTRICTS;
    }
    const match = /^landmark:(\d+):/.exec(sourceKey);
    if (!match) return null;
    const category = Number(match[1]);
    return isLandmarkLayer(category) && category !== MapStatus.SUPERVISOR_DISTRICTS
        ? category
        : null;
}

function matchingContentFor(
    question: Extract<ConfiguredQuestion, { kind: "matching" }>
): MatchingQuestionContent | null {
    if (question.matching) {
        return matchingQuestionContent(
            {
                category: question.matching.category,
                sourceKey: question.matching.sourceKey,
                label: question.matching.label,
            },
            question.matching.revision ?? null
        );
    }
    const sourceKey = question.sourceKey;
    if (!sourceKey) return null;
    const category = inferMatchingCategory(sourceKey);
    if (category === null) return null;
    const district = /^district-([1-9]\d*)$/.exec(sourceKey);
    const label = question.label?.trim() ||
        (district ? `District ${district[1]}` : "Matching selection");
    return matchingQuestionContent({ category, sourceKey, label }, null);
}

/**
 * Build the frozen shareable payload for a configured question. Only explicit
 * shareable inputs enter the payload; live location, anchors, target distance
 * and unrelated map state are excluded.
 */
export function finalizeConfiguredQuestion(
    question: ConfiguredQuestion,
    reference: QuestionReference
): FinalizedQuestion | null {
    let content: QuestionContent;
    if (question.kind === "radar") {
        content = {
            kind: "radar",
            center: clonePoint(question.center),
            radiusMiles: question.radiusMiles,
        };
    } else if (question.kind === "matching") {
        const matching = matchingContentFor(question);
        if (!matching) return null;
        content = matching;
    } else {
        if (!question.thermometer) return null;
        content = {
            kind: "thermometer",
            start: clonePoint(question.thermometer.start),
            finish: clonePoint(question.thermometer.finish),
        };
    }
    const finalized: FinalizedQuestion = { reference, question: content };
    return isFinalizedQuestion(finalized) ? finalized : null;
}

/**
 * The payload to share for a pending question: its frozen payload when saved,
 * otherwise a deterministic payload derived from the old saved question. Old
 * Matching saves without a revision carry null (unknown), never a guess.
 */
export function pendingFinalizedQuestion(
    pending: PendingQuestion
): FinalizedQuestion | null {
    if (
        pending.finalized &&
        finalizedMatchesQuestion(pending.finalized, pending.question, pending.id)
    ) {
        return pending.finalized;
    }
    return finalizeConfiguredQuestion(pending.question, pending.id);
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
    {
        id = createQuestionReference(),
        askedAt = new Date().toISOString(),
        finalized,
    }: PendingOptions = {}
): PendingQuestion {
    const payload = finalized &&
        finalizedMatchesQuestion(finalized, question, id)
        ? structuredClone(finalized)
        : finalizeConfiguredQuestion(question, id);
    return {
        id,
        question: cloneQuestion(question),
        askedAt,
        ...(payload ? { finalized: payload } : {}),
    };
}

function freshPendingId(
    pending: readonly PendingQuestion[],
    excludedId?: string
): string {
    let id = createQuestionReference();
    while (
        id === excludedId ||
        pending.some((question) => question.id === id)
    ) {
        id = createQuestionReference();
    }
    return id;
}

export function addPendingQuestion(
    pending: readonly PendingQuestion[],
    question: ConfiguredQuestion,
    options?: PendingOptions
): PendingQuestion[] {
    const requestedId = options?.id;
    if (
        requestedId !== undefined &&
        (requestedId.length === 0 ||
            pending.some((question) => question.id === requestedId))
    ) {
        return [...pending];
    }
    const id = requestedId ?? freshPendingId(pending);
    const created = createPendingQuestion(question, { ...options, id });
    if (!isPendingQuestion(created) || pending.some(({ id: existing }) => existing === id)) {
        return [...pending];
    }
    return chronological([...pending, created]);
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
 * Replace one awaiting question under a new reference. The returned list is a
 * single committed snapshot: the original leaves and the corrected question
 * enters together.
 */
export function replacePendingQuestion(
    pending: readonly PendingQuestion[],
    id: string,
    question: ConfiguredQuestion,
    options?: PendingOptions
): { pending: PendingQuestion[]; replacement: PendingQuestion } | null {
    const matches = pending.filter((candidate) => candidate.id === id);
    if (matches.length !== 1) return null;
    const requestedId = options?.id;
    if (
        requestedId !== undefined &&
        (requestedId.length === 0 ||
            requestedId === id ||
            pending.some((candidate) => candidate.id === requestedId))
    ) {
        return null;
    }
    const newId = requestedId ?? freshPendingId(pending, id);
    const replacement = createPendingQuestion(question, { ...options, id: newId });
    if (!isPendingQuestion(replacement)) return null;
    const remaining = removePendingQuestion(pending, id);
    if (remaining.some((candidate) => candidate.id === replacement.id)) return null;
    return {
        pending: chronological([...remaining, replacement]),
        replacement,
    };
}

/**
 * Put a pending question back after Undo, keeping its original identity and
 * chronological position. A no-op when it is already present or invalid.
 */
export function restorePendingQuestion(
    pending: readonly PendingQuestion[],
    question: PendingQuestion
): PendingQuestion[] {
    if (!isPendingQuestion(question)) return [...pending];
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
    const matches = pending.filter((question) => question.id === id);
    if (matches.length !== 1) return null;
    const found = matches[0];
    if (!isPendingQuestion(found)) return null;
    if (answer !== "keep" && answer !== "exclude") return null;
    if (clues.some((clue) => clue.reference === id)) return null;
    if (
        options?.id !== undefined &&
        clues.some((clue) => clue.id === options.id)
    ) {
        return null;
    }
    const question = upgradePendingQuestion(found);

    const result = recordQuestionAnswer(
        question.question,
        clues,
        playableArea,
        answer,
        { ...options, reference: id }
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
