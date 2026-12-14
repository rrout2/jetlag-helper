import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import type { CluePoint } from "./clues.ts";
import {
    isThermometerDraft,
    sameThermometerDraft,
    type ThermometerDraft,
} from "./thermometerQuestion.ts";

/**
 * One in-progress question at a time. Drafts live under their own key so a
 * half-configured question is never confused with the saved game or display
 * preferences, and it never constrains the search until it is answered.
 *
 * Later question types extend the union; the storage shape stays one slot.
 */
export const DRAFT_STORAGE_KEY = "jetlag-helper-question-draft";

export type RadarDraft = {
    kind: "radar";
    center: CluePoint | null;
    radius: string;
};

/** A chosen landmark or district, kept by key so a resume restores an override. */
export type MatchingSelection = {
    sourceKey: string;
    label: string;
    /** The chosen feature's point, or null for a region such as a district. */
    point: CluePoint | null;
};

export type MatchingDraft = {
    kind: "matching";
    category: MapStatusType | null;
    /** The point the nearest landmark was measured from. */
    anchor: CluePoint | null;
    selection: MatchingSelection | null;
};

export type QuestionDraft = RadarDraft | ThermometerDraft | MatchingDraft;

function isCluePoint(value: unknown): value is CluePoint {
    const point = value as CluePoint | null;
    return point !== null && typeof point === "object" &&
        Number.isFinite(point.longitude) && Number.isFinite(point.latitude);
}

function isCategory(value: unknown): value is MapStatusType {
    return typeof value === "number" &&
        Number.isInteger(value) &&
        value >= MapStatus.AQUARIUM &&
        value <= MapStatus.FOREIGN_CONSULATES;
}

function isMatchingSelection(value: unknown): value is MatchingSelection {
    const selection = value as MatchingSelection | null;
    return selection !== null && typeof selection === "object" &&
        typeof selection.sourceKey === "string" &&
        typeof selection.label === "string" &&
        (selection.point === null || isCluePoint(selection.point));
}

function isRadarDraft(value: unknown): value is RadarDraft {
    const draft = value as Partial<RadarDraft> | null;
    return draft !== null && typeof draft === "object" &&
        draft.kind === "radar" &&
        (draft.center === null || isCluePoint(draft.center)) &&
        typeof draft.radius === "string";
}

function isMatchingDraft(value: unknown): value is MatchingDraft {
    const draft = value as Partial<MatchingDraft> | null;
    return draft !== null && typeof draft === "object" &&
        draft.kind === "matching" &&
        (draft.category === null || isCategory(draft.category)) &&
        (draft.anchor === null || isCluePoint(draft.anchor)) &&
        (draft.selection === null || isMatchingSelection(draft.selection));
}

function isQuestionDraft(value: unknown): value is QuestionDraft {
    return isRadarDraft(value) || isThermometerDraft(value) || isMatchingDraft(value);
}

export function loadQuestionDraft(): QuestionDraft | null {
    try {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        return isQuestionDraft(parsed) ? parsed : null;
    } catch (error) {
        console.error("Failed to load the question draft:", error);
        return null;
    }
}

export function saveQuestionDraft(draft: QuestionDraft): void {
    try {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch (error) {
        console.error("Failed to save the question draft:", error);
    }
}

export function clearQuestionDraft(): void {
    try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch (error) {
        console.error("Failed to clear the question draft:", error);
    }
}

function samePoint(a: CluePoint | null, b: CluePoint | null): boolean {
    return a === null
        ? b === null
        : b !== null &&
          a.longitude === b.longitude &&
          a.latitude === b.latitude;
}

export function sameQuestionDraft(
    a: QuestionDraft | null,
    b: QuestionDraft | null
): boolean {
    if (a === null || b === null) return a === b;
    if (a.kind !== b.kind) return false;
    if (a.kind === "radar") {
        const other = b as RadarDraft;
        return samePoint(a.center, other.center) && a.radius === other.radius;
    }
    if (a.kind === "thermometer") {
        return sameThermometerDraft(a, b as ThermometerDraft);
    }
    const other = b as MatchingDraft;
    return a.category === other.category &&
        samePoint(a.anchor, other.anchor) &&
        (a.selection === null
            ? other.selection === null
            : other.selection !== null &&
              a.selection.sourceKey === other.selection.sourceKey);
}
