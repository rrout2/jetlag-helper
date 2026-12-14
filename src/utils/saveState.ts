import type { Polygon } from "geojson";
import { DEFAULT_VIEW_STATE } from "../consts/coordinates.ts";
import { polygonArea, type Area, type Clue, type CluePoint } from "./clues.ts";
import { normalizeLandmarkLayers, type LandmarkLayer } from "./landmarkLayers.ts";
import { isMatchingMetadata } from "./matchingMetadata.ts";
import { isPendingQuestion, type PendingQuestion } from "./pendingQuestions.ts";

export const GAME_STORAGE_KEY = "jetlag-helper-state";
export const PREFERENCES_STORAGE_KEY = "jetlag-helper-preferences";
const RECOVERY_KEY = `${GAME_STORAGE_KEY}-recovery`;
export const CURRENT_SAVE_VERSION = 2;

type Point = { longitude: number; latitude: number; name?: string };
type ViewState = { longitude: number; latitude: number; zoom?: number };

export type ThermometerPair = {
    id: string;
    pointA: Point;
    pointB: Point;
    length: number;
};

/**
 * The parts of local storage that belong to the active game. Display
 * preferences live under their own key so changing them can never alter the
 * saved deductions.
 */
export type SavedState = {
    version: typeof CURRENT_SAVE_VERSION;
    clues: Clue[];
    thermometerPairs: ThermometerPair[];
    /** Configured questions waiting for a reply; they never constrain the search. */
    pendingQuestions?: PendingQuestion[];
};

export type DisplayPreferences = {
    isDarkMode: boolean;
    /** Last category chosen through the legacy settings picker. */
    mapStatus: number;
    /** Chosen landmark categories; a temporary question layer is never stored here. */
    landmarkLayers: number[];
    overlayVisible: boolean;
    clueBoundariesVisible: boolean;
    zapperMode: boolean;
    highlightMyPolygon: boolean;
    viewState: ViewState;
};

export const DEFAULT_DISPLAY_PREFERENCES: DisplayPreferences = {
    isDarkMode: false,
    mapStatus: 0,
    landmarkLayers: [],
    overlayVisible: true,
    clueBoundariesVisible: true,
    zapperMode: false,
    highlightMyPolygon: false,
    viewState: DEFAULT_VIEW_STATE,
};

type LegacyState = {
    version: 1 | 2;
    clues?: Clue[];
    thermometerPairs?: ThermometerPair[];
    eliminatedPolygons?: { name: string; coords: Point[] }[];
    eliminatedMultiPolygons?: { key: string; coordinates: Polygon["coordinates"][] }[];
};

function hasPolygonRings(coordinates: unknown): boolean {
    return Array.isArray(coordinates) && coordinates.length > 0 && coordinates.every((ring) =>
        Array.isArray(ring) && ring.length >= 4 && ring.every((position) =>
            Array.isArray(position) && position.length >= 2 && position.every(Number.isFinite)
        )
    );
}

function isArea(area: Area | undefined): boolean {
    if (area?.type === "Polygon") return hasPolygonRings(area.coordinates);
    return area?.type === "MultiPolygon" &&
        Array.isArray(area.coordinates) && area.coordinates.length > 0 &&
        area.coordinates.every(hasPolygonRings);
}

function isCluePoint(point: CluePoint | null | undefined): boolean {
    return point != null && Number.isFinite(point.longitude) && Number.isFinite(point.latitude);
}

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
    if (clue.kind === "radar") {
        return isCluePoint(clue.center) &&
            typeof clue.radiusMiles === "number" && Number.isFinite(clue.radiusMiles) && clue.radiusMiles > 0;
    }
    return (clue.kind === "matching" || clue.kind === "thermometer" || clue.kind === "legacy") &&
        (clue.sourceKey === undefined || typeof clue.sourceKey === "string") &&
        (clue.location === undefined ||
            (typeof clue.location?.label === "string" && isCluePoint(clue.location.point))) &&
        (clue.matching === undefined || isMatchingMetadata(clue.matching)) &&
        isArea(clue.area);
}

function migrateState(saved: LegacyState, raw: string): SavedState {
    const { eliminatedPolygons, eliminatedMultiPolygons } = saved;
    const regions = new Map<string, Polygon["coordinates"][]>();
    let skipped = false;
    function addRegion(key: string, coordinates: Polygon["coordinates"][]) {
        regions.set(key, [...(regions.get(key) ?? []), ...coordinates]);
    }
    for (const { name, coords } of eliminatedPolygons ?? []) {
        const area = Array.isArray(coords) ? polygonArea(coords) : null;
        if (area) addRegion(name, [area.coordinates]);
        else skipped = true;
    }
    for (const { key, coordinates } of eliminatedMultiPolygons ?? []) {
        if (isArea({ type: "MultiPolygon", coordinates })) addRegion(key, coordinates);
        else skipped = true;
    }
    if (skipped) preserveRejectedSave(raw);

    const clues: Clue[] = [...regions].map(([sourceKey, coordinates]) => {
        const name = sourceKey.replace(/-others$/, "").replace(/^district-/, "District ");
        return {
            id: `legacy:${sourceKey}`,
            kind: "legacy",
            label: sourceKey.endsWith("-others") ? `Outside ${name}` : name,
            sourceKey,
            area: { type: "MultiPolygon", coordinates },
            answer: "exclude",
            enabled: true,
        };
    });

    return {
        version: CURRENT_SAVE_VERSION,
        clues,
        thermometerPairs: saved.thermometerPairs ?? [],
    };
}

function preserveRejectedSave(raw: string) {
    console.warn("Some saved clues have invalid geometry or fields. Loading the remaining clues.");
    try {
        localStorage.setItem(RECOVERY_KEY, raw);
    } catch (error) {
        console.error("Failed to save a recovery copy:", error);
    }
}

export function loadSavedState(): SavedState | null {
    try {
        const raw = localStorage.getItem(GAME_STORAGE_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (data?.version === 1) return migrateState(data as LegacyState, raw);
        if (data?.version !== CURRENT_SAVE_VERSION || !Array.isArray(data.clues)) return null;
        const clues = data.clues.filter(isSavedClue) as Clue[];
        if (clues.length !== data.clues.length) preserveRejectedSave(raw);
        const pendingQuestions = Array.isArray(data.pendingQuestions)
            ? data.pendingQuestions.filter(isPendingQuestion)
            : [];
        if (pendingQuestions.length !== (data.pendingQuestions?.length ?? 0)) {
            preserveRejectedSave(raw);
        }
        return {
            version: CURRENT_SAVE_VERSION,
            clues,
            thermometerPairs: Array.isArray(data.thermometerPairs)
                ? data.thermometerPairs as ThermometerPair[]
                : [],
            pendingQuestions,
        };
    } catch (error) {
        console.error("Failed to load state:", error);
        return null;
    }
}

let savingSuspended = false;

/**
 * Stops the debounced writers from persisting React state. Used when local
 * data is being removed: the pagehide flush would otherwise write the old
 * game back after the reload starts.
 */
export function suspendLocalSaves() {
    savingSuspended = true;
}

export function saveState(state: Omit<SavedState, "version">) {
    if (savingSuspended) return;
    try {
        const stored = loadSavedGameRecord();
        localStorage.setItem(GAME_STORAGE_KEY, JSON.stringify({
            ...(stored ?? {}),
            ...state,
            version: stored?.version ?? CURRENT_SAVE_VERSION,
        }));
    } catch (e) {
        console.error("Failed to save state:", e);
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
    return view != null && Number.isFinite(view.longitude) && Number.isFinite(view.latitude) &&
        (view.zoom === undefined || Number.isFinite(view.zoom));
}

function hasPreferences(value: unknown): boolean {
    if (!value || typeof value !== "object") return false;
    return ["isDarkMode", "mapStatus", "landmarkLayers", "overlayVisible",
        "clueBoundariesVisible", "showEliminatedAreas",
        "zapperMode", "highlightMyPolygon", "viewState"]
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
        const data = JSON.parse(raw) as
            (Partial<DisplayPreferences> & { showEliminatedAreas?: boolean }) | null;
        if (!hasPreferences(data)) return null;
        const mapStatus = typeof data?.mapStatus === "number" && Number.isInteger(data.mapStatus)
            ? data.mapStatus : DEFAULT_DISPLAY_PREFERENCES.mapStatus;
        // Older saves only knew a single Map category; seed that as one chosen layer.
        const landmarkLayers: LandmarkLayer[] = Array.isArray(data?.landmarkLayers)
            ? normalizeLandmarkLayers(data.landmarkLayers)
            : normalizeLandmarkLayers([mapStatus]);
        return {
            isDarkMode: typeof data?.isDarkMode === "boolean"
                ? data.isDarkMode : DEFAULT_DISPLAY_PREFERENCES.isDarkMode,
            mapStatus,
            landmarkLayers,
            overlayVisible: typeof data?.overlayVisible === "boolean"
                ? data.overlayVisible
                : typeof data?.showEliminatedAreas === "boolean"
                    ? data.showEliminatedAreas
                    : DEFAULT_DISPLAY_PREFERENCES.overlayVisible,
            clueBoundariesVisible: typeof data?.clueBoundariesVisible === "boolean"
                ? data.clueBoundariesVisible
                : DEFAULT_DISPLAY_PREFERENCES.clueBoundariesVisible,
            zapperMode: typeof data?.zapperMode === "boolean"
                ? data.zapperMode : DEFAULT_DISPLAY_PREFERENCES.zapperMode,
            highlightMyPolygon: typeof data?.highlightMyPolygon === "boolean"
                ? data.highlightMyPolygon : DEFAULT_DISPLAY_PREFERENCES.highlightMyPolygon,
            viewState: isViewState(data?.viewState)
                ? data.viewState : DEFAULT_DISPLAY_PREFERENCES.viewState,
        };
    } catch (error) {
        console.error("Failed to load display preferences:", error);
        return null;
    }
}

export function saveDisplayPreferences(preferences: DisplayPreferences) {
    if (savingSuspended) return;
    try {
        localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    } catch (e) {
        console.error("Failed to save display preferences:", e);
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
    try {
        const raw = localStorage.getItem(GAME_STORAGE_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        return data && typeof data === "object" && !Array.isArray(data) ? data : null;
    } catch (error) {
        console.error("Failed to read the saved game record:", error);
        return null;
    }
}

/** Removes the active game and display preferences, including recovery copies. */
export function clearLocalData() {
    clearSavedGameRecord();
    try {
        localStorage.removeItem(PREFERENCES_STORAGE_KEY);
    } catch (error) {
        console.error("Failed to clear display preferences:", error);
    }
}
