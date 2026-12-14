import { LANDMARK_LAYERS, type MapStatusType } from "../consts/mapLayers.ts";
import type { CluePoint } from "./clues.ts";
import type { MatchingSelection, QuestionDraft } from "./questionDraft.ts";
import { DEFAULT_RADAR_RADIUS } from "./questionForms.ts";
import { DEFAULT_THERMOMETER_TARGET } from "./thermometerQuestion.ts";

/**
 * Turn the live question forms into the one persisted draft slot. A form that
 * still matches its empty defaults contributes no draft, so opening Ask does
 * not create a resume banner for a question the seeker never started.
 */

export type DraftSummary = {
    kind: QuestionDraft["kind"];
    label: string;
    detail: string;
};

export function radarDraft(
    center: CluePoint | null,
    radius: string
): QuestionDraft | null {
    return center === null && radius === DEFAULT_RADAR_RADIUS
        ? null
        : { kind: "radar", center, radius };
}

export function thermometerDraft(
    start: CluePoint | null,
    finish: CluePoint | null,
    target: string
): QuestionDraft | null {
    return start === null &&
        finish === null &&
        target === DEFAULT_THERMOMETER_TARGET
        ? null
        : { kind: "thermometer", start, finish, target };
}

export function matchingDraft(
    category: MapStatusType | null,
    anchor: CluePoint | null,
    selection: MatchingSelection | null
): QuestionDraft | null {
    return category === null && anchor === null && selection === null
        ? null
        : { kind: "matching", category, anchor, selection };
}

export function draftSummary(draft: QuestionDraft | null): DraftSummary | null {
    if (draft === null) return null;
    if (draft.kind === "radar") {
        return {
            kind: "radar",
            label: "Radar",
            detail: draft.center
                ? `Center pinned · ${draft.radius} mi`
                : `Radius ${draft.radius} mi`,
        };
    }
    if (draft.kind === "thermometer") {
        return {
            kind: "thermometer",
            label: "Thermometer",
            detail: [
                `${draft.target} mi target`,
                draft.start ? "start pinned" : "start pending",
                draft.finish ? "finish pinned" : "finish pending",
            ].join(" · "),
        };
    }
    return {
        kind: "matching",
        label: "Matching",
        detail: [
            draft.category === null
                ? "No category selected"
                : LANDMARK_LAYERS.find(({ value }) => value === draft.category)?.label ??
                  "Category selected",
            draft.selection?.label,
        ].filter(Boolean).join(" · "),
    };
}
