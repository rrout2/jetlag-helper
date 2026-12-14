import type { Polygon } from "geojson";
import { polygonArea, type Area, type Clue, type CluePoint } from "./clues.ts";

const SAVE_KEY = "jetlag-helper-state";
const RECOVERY_KEY = `${SAVE_KEY}-recovery`;
const CURRENT_VERSION = 2;

type Point = { longitude: number; latitude: number; name?: string };

export type SavedState = {
    version: typeof CURRENT_VERSION;
    clues: Clue[];
    thermometerPairs: {
        id: string;
        pointA: Point;
        pointB: Point;
        length: number;
    }[];
    mapStatus: number;
    overlayVisible: boolean;
    zapperMode: boolean;
    highlightMyPolygon: boolean;
    isDarkMode: boolean;
    viewState: { longitude: number; latitude: number; zoom?: number };
};

type LegacyState = Omit<SavedState, "version" | "clues" | "overlayVisible"> & {
    version: 1;
    eliminatedPolygons?: { name: string; coords: Point[] }[];
    eliminatedMultiPolygons?: { key: string; coordinates: Polygon["coordinates"][] }[];
    showEliminatedAreas?: boolean;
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

function isSavedClue(value: unknown): value is Clue {
    const clue = value as Partial<Clue> | null;
    if (!clue || typeof clue.id !== "string" || typeof clue.label !== "string" ||
        typeof clue.enabled !== "boolean" || (clue.answer !== "keep" && clue.answer !== "exclude")) {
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
        isArea(clue.area);
}

function migrateState(saved: LegacyState, raw: string): SavedState {
    const { eliminatedPolygons, eliminatedMultiPolygons, showEliminatedAreas, ...rest } = saved;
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
        ...rest,
        version: CURRENT_VERSION,
        clues,
        overlayVisible: showEliminatedAreas ?? true,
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
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (data?.version === 1) return migrateState(data as LegacyState, raw);
        if (data?.version !== CURRENT_VERSION || !Array.isArray(data.clues)) return null;
        const saved = data as SavedState;
        const clues = saved.clues.filter(isSavedClue);
        if (clues.length !== saved.clues.length) preserveRejectedSave(raw);
        return { ...saved, clues };
    } catch (error) {
        console.error("Failed to load state:", error);
        return null;
    }
}

export function saveState(state: Omit<SavedState, "version">) {
    try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({ ...state, version: CURRENT_VERSION }));
    } catch (e) {
        console.error("Failed to save state:", e);
    }
}

export function loadDarkModeFromStorage(): boolean {
    try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return false;
        const data = JSON.parse(raw);
        return data?.isDarkMode ?? false;
    } catch {
        return false;
    }
}
