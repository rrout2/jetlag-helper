import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import { matchingEditState, thermometerEditState } from "./clueEdits.ts";
import type { Clue, CluePoint } from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";
import { isLandmarkLayer } from "./landmarkLayers.ts";
import type { MatchingDraft, QuestionDraft, RadarDraft } from "./questionDraft.ts";
import type { ConfiguredQuestion, QuestionAnswer } from "./questionOutcome.ts";
import {
    DEFAULT_THERMOMETER_TARGET,
    type ThermometerDraft,
} from "./thermometerQuestion.ts";

/**
 * Every in-progress question form in one value.
 *
 * The three question types share one draft slot, one editor and one panel
 * lifecycle, so their fields belong together: a reset is one function instead
 * of a hand-copied list of setters, and a type-specific change cannot forget
 * the placement flags of another type.
 */

export type ThermometerEndpoint = "start" | "finish";

export const DEFAULT_RADAR_RADIUS = "1";

export type QuestionFormsState = {
    radarCenter: CluePoint | null;
    radarRadius: string;
    isPlacingRadar: boolean;
    radarPreviewAnswer: QuestionAnswer;

    matchingCategory: MapStatusType | null;
    matchingAnchor: CluePoint | null;
    matchingChosenKey: string | null;
    isPlacingMatching: boolean;
    matchingPreviewAnswer: QuestionAnswer;

    thermometerStart: CluePoint | null;
    thermometerFinish: CluePoint | null;
    thermometerTarget: string;
    thermometerPlacing: ThermometerEndpoint | null;
    thermometerError: string | null;
    thermometerPreviewAnswer: QuestionAnswer;
};

export function emptyQuestionForms(): QuestionFormsState {
    return {
        radarCenter: null,
        radarRadius: DEFAULT_RADAR_RADIUS,
        isPlacingRadar: false,
        radarPreviewAnswer: "keep",
        matchingCategory: null,
        matchingAnchor: null,
        matchingChosenKey: null,
        isPlacingMatching: false,
        matchingPreviewAnswer: "keep",
        thermometerStart: null,
        thermometerFinish: null,
        thermometerTarget: DEFAULT_THERMOMETER_TARGET,
        thermometerPlacing: null,
        thermometerError: null,
        thermometerPreviewAnswer: "keep",
    };
}

export function questionFormsFromDraft(draft: QuestionDraft | null): QuestionFormsState {
    const state = emptyQuestionForms();
    if (draft?.kind === "radar") return { ...state, ...radarFromDraft(draft) };
    if (draft?.kind === "matching") return { ...state, ...matchingFromDraft(draft) };
    if (draft?.kind === "thermometer") return { ...state, ...thermometerFromDraft(draft) };
    return state;
}

function radarFromDraft(draft: RadarDraft) {
    return {
        radarCenter: draft.center,
        radarRadius: draft.radius,
    };
}

function matchingFromDraft(draft: MatchingDraft) {
    return {
        // The category paints a temporary layer, so it waits for the draft to
        // be resumed. A reload alone must not add landmarks to the map.
        matchingCategory: null,
        matchingAnchor: draft.anchor,
        matchingChosenKey: draft.selection?.sourceKey ?? null,
    };
}

function thermometerFromDraft(draft: ThermometerDraft) {
    return {
        thermometerStart: draft.start,
        thermometerFinish: draft.finish,
        thermometerTarget: draft.target,
    };
}

/** Clear the Radar form only; another type's unfinished work stays put. */
export function resetRadarForm(state: QuestionFormsState): QuestionFormsState {
    return {
        ...state,
        radarCenter: null,
        radarRadius: DEFAULT_RADAR_RADIUS,
        isPlacingRadar: false,
        radarPreviewAnswer: "keep",
    };
}

/** Clear the Matching form only; another type's unfinished work stays put. */
export function resetMatchingForm(state: QuestionFormsState): QuestionFormsState {
    return {
        ...state,
        matchingCategory: null,
        matchingAnchor: null,
        matchingChosenKey: null,
        isPlacingMatching: false,
        matchingPreviewAnswer: "keep",
    };
}

/** Clear the Thermometer form only; another type's unfinished work stays put. */
export function resetThermometerForm(state: QuestionFormsState): QuestionFormsState {
    return {
        ...state,
        thermometerStart: null,
        thermometerFinish: null,
        thermometerTarget: DEFAULT_THERMOMETER_TARGET,
        thermometerPlacing: null,
        thermometerError: null,
        thermometerPreviewAnswer: "keep",
    };
}

/**
 * Clear all three forms. Used when the draft is discarded, a game is replaced
 * or an edit is abandoned. Saved drafts and live walks are cleared separately
 * because they live outside these fields.
 */
export function resetQuestionForms(): QuestionFormsState {
    return emptyQuestionForms();
}

/** Leave question forms alone but stop placing a point on any of them. */
export function resetQuestionPlacement(state: QuestionFormsState): QuestionFormsState {
    return {
        ...state,
        isPlacingRadar: false,
        isPlacingMatching: false,
        thermometerPlacing: null,
    };
}

export function setRadarPlacement(
    state: QuestionFormsState,
    placing: boolean
): QuestionFormsState {
    return {
        ...state,
        isPlacingRadar: placing,
        isPlacingMatching: placing ? false : state.isPlacingMatching,
        thermometerPlacing: placing ? null : state.thermometerPlacing,
    };
}

export function setMatchingPlacement(
    state: QuestionFormsState,
    placing: boolean
): QuestionFormsState {
    return {
        ...state,
        isPlacingMatching: placing,
        isPlacingRadar: placing ? false : state.isPlacingRadar,
        thermometerPlacing: placing ? null : state.thermometerPlacing,
    };
}

export function setThermometerPlacement(
    state: QuestionFormsState,
    endpoint: ThermometerEndpoint | null
): QuestionFormsState {
    return {
        ...state,
        thermometerPlacing: endpoint,
        thermometerError: null,
        isPlacingRadar: endpoint ? false : state.isPlacingRadar,
        isPlacingMatching: endpoint ? false : state.isPlacingMatching,
    };
}

/**
 * Open a new question. A saved draft of the chosen type restores its fields;
 * the other types keep their own fields so switching back does not lose them.
 * The temporary matching layer and manual override are navigation state and
 * always start clean.
 */
export function questionFormsForNewQuestion(
    state: QuestionFormsState,
    kind: Clue["kind"],
    savedDraft: QuestionDraft | null
): QuestionFormsState {
    const cleared: QuestionFormsState = {
        ...state,
        matchingCategory: null,
        matchingChosenKey: null,
        isPlacingMatching: false,
    };
    if (kind === "radar") {
        const saved = savedDraft?.kind === "radar" ? savedDraft : null;
        return {
            ...cleared,
            radarCenter: saved?.center ?? null,
            radarRadius: saved?.radius ?? DEFAULT_RADAR_RADIUS,
            radarPreviewAnswer: "keep",
            isPlacingRadar: false,
        };
    }
    if (kind === "matching") {
        const saved = savedDraft?.kind === "matching" ? savedDraft : null;
        return {
            ...cleared,
            matchingCategory: saved?.category ?? null,
            matchingAnchor: saved?.anchor ?? null,
            matchingChosenKey: saved?.selection?.sourceKey ?? null,
            matchingPreviewAnswer: "keep",
        };
    }
    const saved = savedDraft?.kind === "thermometer" ? savedDraft : null;
    return {
        ...cleared,
        thermometerStart: saved?.start ?? null,
        thermometerFinish: saved?.finish ?? null,
        thermometerTarget: saved?.target ?? DEFAULT_THERMOMETER_TARGET,
        thermometerPlacing: null,
        thermometerError: null,
        thermometerPreviewAnswer: "keep",
    };
}

function categoryFromKey(sourceKey: string | null): MapStatusType | null {
    if (!sourceKey) return null;
    if (/^district-/.test(sourceKey)) return MapStatus.SUPERVISOR_DISTRICTS;
    const match = /^landmark:(\d+):/.exec(sourceKey);
    if (!match) return null;
    const category = Number(match[1]);
    return isLandmarkLayer(category) ? category : null;
}

function pointFromLandmarkKey(sourceKey: string | undefined): CluePoint | null {
    const match = /^landmark:\d+:(-?[\d.]+):(-?[\d.]+)$/.exec(sourceKey ?? "");
    if (!match) return null;
    const point = { longitude: Number(match[1]), latitude: Number(match[2]) };
    return isGeoPoint(point) ? point : null;
}

/**
 * Load an awaiting question into the matching form for correction. The
 * original pending question stays untouched until an explicit replacement.
 */
export function questionFormsForPendingQuestion(
    state: QuestionFormsState,
    question: ConfiguredQuestion
): QuestionFormsState {
    if (question.kind === "radar") {
        return {
            ...state,
            radarCenter: { ...question.center },
            radarRadius: String(question.radiusMiles),
            isPlacingRadar: false,
            matchingCategory: null,
            matchingChosenKey: null,
            isPlacingMatching: false,
            thermometerPlacing: null,
            radarPreviewAnswer: "keep",
        };
    }
    if (question.kind === "matching") {
        const metadata = question.matching;
        const sourceKey = metadata?.sourceKey ?? question.sourceKey ?? null;
        const category = metadata?.category ?? categoryFromKey(sourceKey);
        const anchor = metadata?.anchor
            ? { ...metadata.anchor }
            : question.location
                ? { ...question.location.point }
                : pointFromLandmarkKey(sourceKey ?? undefined);
        return {
            ...state,
            radarCenter: null,
            radarRadius: DEFAULT_RADAR_RADIUS,
            isPlacingRadar: false,
            matchingCategory: category !== null && isLandmarkLayer(category)
                ? category
                : null,
            matchingAnchor: anchor,
            matchingChosenKey: sourceKey,
            isPlacingMatching: false,
            matchingPreviewAnswer: "keep",
            thermometerPlacing: null,
        };
    }
    const metadata = question.thermometer;
    return {
        ...state,
        radarCenter: null,
        radarRadius: DEFAULT_RADAR_RADIUS,
        isPlacingRadar: false,
        matchingCategory: null,
        matchingChosenKey: null,
        isPlacingMatching: false,
        thermometerStart: metadata
            ? { ...metadata.start }
            : null,
        thermometerFinish: metadata
            ? { ...metadata.finish }
            : question.location
                ? { ...question.location.point }
                : null,
        thermometerTarget: metadata
            ? String(metadata.target)
            : DEFAULT_THERMOMETER_TARGET,
        thermometerPlacing: null,
        thermometerError: null,
        thermometerPreviewAnswer: "keep",
    };
}

/**
 * Load a recorded clue into its editor. The editor borrows the form fields of
 * that type while leaving every other form, the saved draft and the live walk
 * untouched; only Save writes the correction back.
 */
export function questionFormsForClue(
    state: QuestionFormsState,
    clue: Clue
): QuestionFormsState {
    if (clue.kind === "radar") {
        return {
            ...state,
            radarCenter: clue.center,
            radarRadius: String(clue.radiusMiles),
            // Editing starts at the recorded center; the seeker explicitly
            // chooses Re-pin instead of being dropped into map placement.
            isPlacingRadar: false,
            isPlacingMatching: false,
            thermometerPlacing: null,
            radarPreviewAnswer: clue.answer,
        };
    }
    if (clue.kind === "matching") {
        const edit = matchingEditState(clue);
        return {
            ...state,
            matchingCategory: edit.category !== null && isLandmarkLayer(edit.category)
                ? edit.category
                : null,
            matchingAnchor: edit.anchor,
            matchingChosenKey: edit.sourceKey,
            isPlacingMatching: false,
            matchingPreviewAnswer: clue.answer,
        };
    }
    const edit = thermometerEditState(clue);
    return {
        ...state,
        thermometerStart: edit.start,
        thermometerFinish: edit.finish,
        thermometerTarget: edit.target,
        thermometerPlacing: null,
        thermometerError: null,
        thermometerPreviewAnswer: clue.answer,
    };
}
