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

export type QuestionDraft = RadarDraft | ThermometerDraft;

function isCluePoint(value: unknown): value is CluePoint {
    const point = value as CluePoint | null;
    return point !== null && typeof point === "object" &&
        Number.isFinite(point.longitude) && Number.isFinite(point.latitude);
}

function isRadarDraft(value: unknown): value is RadarDraft {
    const draft = value as Partial<RadarDraft> | null;
    return draft !== null && typeof draft === "object" &&
        draft.kind === "radar" &&
        (draft.center === null || isCluePoint(draft.center)) &&
        typeof draft.radius === "string";
}

function isQuestionDraft(value: unknown): value is QuestionDraft {
    return isRadarDraft(value) || isThermometerDraft(value);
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

export function sameQuestionDraft(
    a: QuestionDraft | null,
    b: QuestionDraft | null
): boolean {
    if (a === null || b === null) return a === b;
    if (a.kind === "radar") {
        return b.kind === "radar" &&
            (a.center === null
                ? b.center === null
                : b.center !== null &&
                  a.center.longitude === b.center.longitude &&
                  a.center.latitude === b.center.latitude) &&
            a.radius === b.radius;
    }
    return b.kind === "thermometer" && sameThermometerDraft(a, b);
}
