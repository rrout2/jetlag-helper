import { DEFAULT_VIEW_STATE } from "../consts/coordinates.ts";
import { type Area, type Clue, type CluePoint } from "./clues.ts";
import { isArea } from "./geoJson.ts";
import { readStoredRecord } from "./localJson.ts";
import {
    isGeoPoint,
    isValidLatitude,
    isValidLongitude,
} from "./geoPoint.ts";
import { isLandmarkLayer, landmarkCoordinates, normalizeLandmarkLayers } from "./landmarkLayers.ts";
import { candidateForSelection } from "./landmarkMatching.ts";
import { voronoiCells } from "./voronoi.ts";
import { DEFAULT_MAP_STYLE, isMapStyleId, type MapStyleId } from "./mapStyles.ts";
import { isMatchingMetadata } from "./matchingMetadata.ts";
import {
    isPendingQuestion,
    upgradePendingQuestion,
    type PendingQuestion,
} from "./pendingQuestions.ts";
import { isQuestionReference } from "./shareLinks.ts";
import { isThermometerMetadata } from "./thermometerMetadata.ts";

export const GAME_STORAGE_KEY = "jetlag-helper-state";
export const PREFERENCES_STORAGE_KEY = "jetlag-helper-preferences";
const RECOVERY_KEY = `${GAME_STORAGE_KEY}-recovery`;
export const CURRENT_SAVE_VERSION = 2;

/**
 * Stamp fresh snapshots with this build's schema. A newer numeric version is
 * kept so opaque fields from a future record retain their tag, while legacy or
 * malformed tags cannot leave fresh data unreadable by this build.
 */
export function saveVersionForWrite(stored: Record<string, unknown> | null): number {
    const version = stored?.version;
    return typeof version === "number" &&
        Number.isInteger(version) &&
        version > CURRENT_SAVE_VERSION
        ? version
        : CURRENT_SAVE_VERSION;
}

type ViewState = { longitude: number; latitude: number; zoom?: number };

/**
 * The parts of local storage that belong to the active game. Display
 * preferences live under their own key so changing them can never alter the
 * saved deductions.
 */
export type SavedState = {
    version: typeof CURRENT_SAVE_VERSION;
    clues: Clue[];
    /** Configured questions waiting for a reply; they never constrain the search. */
    pendingQuestions?: PendingQuestion[];
    /** References retired by replacement so old answer links cannot apply. */
    retiredQuestionRefs?: string[];
};

/** The active game as the Seeker owns it, before empty optional fields are elided. */
export type ActiveGameState = {
    clues: Clue[];
    pendingQuestions: PendingQuestion[];
    retiredQuestionRefs: string[];
};

/** Canonical stored shape for the active game snapshot. */
export function savedStateForGame({
    clues,
    pendingQuestions,
    retiredQuestionRefs,
}: ActiveGameState): Omit<SavedState, "version"> {
    return {
        clues,
        pendingQuestions,
        ...(retiredQuestionRefs.length > 0 ? { retiredQuestionRefs } : {}),
    };
}

export type DisplayPreferences = {
    isDarkMode: boolean;
    /** Chosen landmark categories; a temporary question layer is never stored here. */
    landmarkLayers: number[];
    overlayVisible: boolean;
    clueBoundariesVisible: boolean;
    /** The basemap is chosen separately from dark mode. */
    mapStyle: MapStyleId;
    viewState: ViewState;
};

export const DEFAULT_DISPLAY_PREFERENCES: DisplayPreferences = {
    isDarkMode: false,
    landmarkLayers: [],
    overlayVisible: true,
    clueBoundariesVisible: true,
    mapStyle: DEFAULT_MAP_STYLE,
    viewState: DEFAULT_VIEW_STATE,
};

function isAnswerTimestamp(value: unknown): boolean {
    return value === undefined ||
        (typeof value === "string" && !Number.isNaN(Date.parse(value)));
}

function isSavedClue(value: unknown): value is Clue {
    const clue = value as Partial<Clue> | null;
    if (!clue || typeof clue.id !== "string" || typeof clue.label !== "string" ||
        typeof clue.enabled !== "boolean" || (clue.answer !== "keep" && clue.answer !== "exclude") ||
        !isAnswerTimestamp(clue.answeredAt)) {
        return false;
    }
    if (clue.reference !== undefined && !isQuestionReference(clue.reference)) {
        return false;
    }
    if (clue.kind === "radar") {
        return isGeoPoint(clue.center) &&
            typeof clue.radiusMiles === "number" && Number.isFinite(clue.radiusMiles) && clue.radiusMiles > 0;
    }
    const areaClue = value as {
        sourceKey?: unknown;
        location?: { label?: unknown; point?: CluePoint };
        matching?: unknown;
        thermometer?: unknown;
        area?: Area;
    };
    const common = (areaClue.sourceKey === undefined || typeof areaClue.sourceKey === "string") &&
        (areaClue.location === undefined ||
            (typeof areaClue.location.label === "string" && isGeoPoint(areaClue.location.point))) &&
        isArea(areaClue.area);
    if (clue.kind === "matching") {
        return common && (areaClue.matching === undefined || isMatchingMetadata(areaClue.matching));
    }
    return clue.kind === "thermometer" && common &&
        (areaClue.thermometer === undefined || isThermometerMetadata(areaClue.thermometer));
}

function preserveRejectedSave(raw: string) {
    console.warn("Some saved clues have invalid geometry or fields. Loading the remaining clues.");
    try {
        localStorage.setItem(RECOVERY_KEY, raw);
    } catch (error) {
        console.error("Failed to save a recovery copy:", error);
    }
}

function restoreLandmarkBounds(item: Clue | PendingQuestion["question"]) {
    if (item.kind !== "matching" || item.area.type !== "Polygon") return;
    const key = item.sourceKey ?? item.matching?.sourceKey;
    if (!key?.startsWith("landmark:")) return;
    // Only rebuild cells clipped to the former north or south map edge.
    const touchesOldEdge = item.area.coordinates[0].some(([, y]) =>
        Math.abs(y - 37.817117) < 1e-8 || Math.abs(y - 37.708856) < 1e-8
    );
    if (!touchesOldEdge) return;
    const layer = Number(key.split(":")[1]);
    if (!isLandmarkLayer(layer)) return;
    const points = landmarkCoordinates(layer);
    const candidate = candidateForSelection(layer, points, voronoiCells(points), null, key);
    if (candidate) item.area = candidate.area;
}

export function loadSavedState(): SavedState | null {
    try {
        const raw = localStorage.getItem(GAME_STORAGE_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (data?.version !== CURRENT_SAVE_VERSION || !Array.isArray(data.clues)) return null;
        const clues = data.clues.filter(isSavedClue) as Clue[];
        if (clues.length !== data.clues.length) preserveRejectedSave(raw);
        const pendingQuestions: PendingQuestion[] = Array.isArray(data.pendingQuestions)
            ? data.pendingQuestions.filter(isPendingQuestion).map(upgradePendingQuestion)
            : [];
        if (pendingQuestions.length !== (data.pendingQuestions?.length ?? 0)) {
            preserveRejectedSave(raw);
        }
        clues.forEach(restoreLandmarkBounds);
        pendingQuestions.forEach(({ question }) => restoreLandmarkBounds(question));
        const retiredQuestionRefs: string[] = Array.isArray(data.retiredQuestionRefs)
            ? data.retiredQuestionRefs.filter(isQuestionReference)
            : [];
        return {
            version: CURRENT_SAVE_VERSION,
            clues,
            pendingQuestions,
            ...(retiredQuestionRefs.length > 0 ? { retiredQuestionRefs } : {}),
        };
    } catch (error) {
        console.error("Failed to load state:", error);
        return null;
    }
}

/**
 * Keep stored fields added by newer records without letting an older known
 * field survive a full snapshot that intentionally omits it as empty.
 */
function retainedStoredFields(stored: Record<string, unknown> | null): Record<string, unknown> {
    const retained = { ...(stored ?? {}) };
    delete retained.clues;
    delete retained.pendingQuestions;
    delete retained.retiredQuestionRefs;
    delete retained.version;
    return retained;
}

export function saveState(state: Omit<SavedState, "version">): boolean {
    try {
        const stored = loadSavedGameRecord();
        localStorage.setItem(GAME_STORAGE_KEY, JSON.stringify({
            ...retainedStoredFields(stored),
            ...state,
            version: saveVersionForWrite(stored),
        }));
        return true;
    } catch (e) {
        console.error("Failed to save state:", e);
        return false;
    }
}

/** Removes only the active game, leaving preferences and archives. */
export function clearSavedGameRecord() {
    try {
        localStorage.removeItem(GAME_STORAGE_KEY);
        localStorage.removeItem(RECOVERY_KEY);
    } catch (error) {
        console.error("Failed to clear the active game:", error);
    }
}

function isViewState(value: unknown): value is ViewState {
    const view = value as ViewState | null;
    return view != null &&
        isValidLongitude(view.longitude) &&
        isValidLatitude(view.latitude) &&
        (view.zoom === undefined || Number.isFinite(view.zoom));
}

function hasPreferences(value: unknown): boolean {
    if (!value || typeof value !== "object") return false;
    return ["isDarkMode", "landmarkLayers", "overlayVisible",
        "clueBoundariesVisible", "mapStyle", "viewState"]
        .some((key) => key in value);
}

/**
 * Stored display preferences. Saves written before preferences had their own
 * key keep them beside the game, so fall back to that copy once.
 */
export function loadDisplayPreferences(): DisplayPreferences | null {
    try {
        const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY) ??
            localStorage.getItem(GAME_STORAGE_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw) as Partial<DisplayPreferences> | null;
        if (!hasPreferences(data)) return null;
        return {
            isDarkMode: typeof data?.isDarkMode === "boolean"
                ? data.isDarkMode : DEFAULT_DISPLAY_PREFERENCES.isDarkMode,
            landmarkLayers: normalizeLandmarkLayers(data?.landmarkLayers),
            overlayVisible: typeof data?.overlayVisible === "boolean"
                ? data.overlayVisible
                : DEFAULT_DISPLAY_PREFERENCES.overlayVisible,
            clueBoundariesVisible: typeof data?.clueBoundariesVisible === "boolean"
                ? data.clueBoundariesVisible
                : DEFAULT_DISPLAY_PREFERENCES.clueBoundariesVisible,
            mapStyle: isMapStyleId(data?.mapStyle)
                ? data.mapStyle
                : DEFAULT_DISPLAY_PREFERENCES.mapStyle,
            viewState: isViewState(data?.viewState)
                ? data.viewState : DEFAULT_DISPLAY_PREFERENCES.viewState,
        };
    } catch (error) {
        console.error("Failed to load display preferences:", error);
        return null;
    }
}

export function saveDisplayPreferences(preferences: DisplayPreferences): boolean {
    try {
        localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
        return true;
    } catch (e) {
        console.error("Failed to save display preferences:", e);
        return false;
    }
}

export function loadDarkModeFromStorage(): boolean {
    return loadDisplayPreferences()?.isDarkMode ?? false;
}

/**
 * The full active-game record as stored, so archiving can carry fields added by
 * later question types without knowing their shape.
 */
export function loadSavedGameRecord(): Record<string, unknown> | null {
    return readStoredRecord(GAME_STORAGE_KEY);
}

/** Removes display preferences, leaving the active game and archives alone. */
export function clearDisplayPreferences() {
    try {
        localStorage.removeItem(PREFERENCES_STORAGE_KEY);
    } catch (error) {
        console.error("Failed to clear display preferences:", error);
    }
}
