import {
    AQUARIUMS,
    DOG_PARKS,
    FARMERS_MARKETS,
    FOREIGN_CONSULATES,
    GOLF_COURSES,
    HOSPITALS,
    LIBRARIES,
    MOUNTAINS,
    THEATERS,
    type MapCoordinates,
} from "../consts/coordinates.ts";
import { LANDMARK_LAYERS, MapStatus, type MapStatusType } from "../consts/mapLayers.ts";

/** A landmark category that can be painted on the map. None is not a layer. */
export type LandmarkLayer = Exclude<MapStatusType, typeof MapStatus.NONE>;

export const LANDMARK_LAYER_VALUES: readonly LandmarkLayer[] =
    LANDMARK_LAYERS.map(({ value }) => value as LandmarkLayer);

/** One distinct marker color per category, so several layers stay readable. */
export const LANDMARK_COLORS: Record<LandmarkLayer, string> = {
    [MapStatus.AQUARIUM]: "#2e9bd6",
    [MapStatus.THEATERS]: "#c85cd8",
    [MapStatus.MOUNTAINS]: "#7a9f4f",
    [MapStatus.GOLF_COURSES]: "#4caf50",
    [MapStatus.SUPERVISOR_DISTRICTS]: "#d8a13a",
    [MapStatus.HOSPITALS]: "#d64545",
    [MapStatus.DOG_PARKS]: "#a9743f",
    [MapStatus.LIBRARIES]: "#6c79d8",
    [MapStatus.FARMERS_MARKETS]: "#e08b2d",
    [MapStatus.FOREIGN_CONSULATES]: "#3aa7a0",
};

export type LandmarkShape = "circle" | "square" | "diamond" | "triangle";

/** Marker shapes reinforce the color difference without relying on color alone. */
export const LANDMARK_SHAPES: Record<LandmarkLayer, LandmarkShape> = {
    [MapStatus.AQUARIUM]: "circle",
    [MapStatus.THEATERS]: "circle",
    [MapStatus.MOUNTAINS]: "triangle",
    [MapStatus.GOLF_COURSES]: "square",
    [MapStatus.SUPERVISOR_DISTRICTS]: "diamond",
    [MapStatus.HOSPITALS]: "circle",
    [MapStatus.DOG_PARKS]: "square",
    [MapStatus.LIBRARIES]: "circle",
    [MapStatus.FARMERS_MARKETS]: "diamond",
    [MapStatus.FOREIGN_CONSULATES]: "square",
};

/** Shared color for the boundaries of a Clue's selected region. */
export const CLUE_BOUNDARY_COLOR = "#8f7bd8";

const SHAPE_STYLES: Record<LandmarkShape, {
    borderRadius: string;
    transform?: string;
    clipPath?: string;
}> = {
    circle: { borderRadius: "50%" },
    square: { borderRadius: "2px" },
    diamond: { borderRadius: "2px", transform: "rotate(45deg)" },
    triangle: { borderRadius: "0", clipPath: "polygon(50% 0%, 100% 100%, 0% 100%)" },
};

export function isLandmarkLayer(value: unknown): value is LandmarkLayer {
    return typeof value === "number" &&
        Number.isInteger(value) &&
        LANDMARK_LAYER_VALUES.includes(value as LandmarkLayer);
}

/** Keep only known categories, once each, in the picker's stable order. */
export function normalizeLandmarkLayers(value: unknown): LandmarkLayer[] {
    if (!Array.isArray(value)) return [];
    const chosen = new Set(value.filter(isLandmarkLayer));
    return LANDMARK_LAYER_VALUES.filter((layer) => chosen.has(layer));
}

export function toggleLandmarkLayer(
    layers: readonly LandmarkLayer[],
    layer: LandmarkLayer
): LandmarkLayer[] {
    const next = new Set(layers);
    if (next.has(layer)) next.delete(layer);
    else next.add(layer);
    return LANDMARK_LAYER_VALUES.filter((value) => next.has(value));
}

/** Combine saved choices with the layer a question is using right now. */
export function withTemporaryLayer(
    layers: readonly LandmarkLayer[],
    temporary: MapStatusType | null
): LandmarkLayer[] {
    const next = new Set(layers);
    if (isLandmarkLayer(temporary)) next.add(temporary);
    return LANDMARK_LAYER_VALUES.filter((value) => next.has(value));
}

export function landmarkCoordinates(layer: MapStatusType): readonly MapCoordinates[] {
    switch (layer) {
        case MapStatus.AQUARIUM: return AQUARIUMS;
        case MapStatus.THEATERS: return THEATERS;
        case MapStatus.MOUNTAINS: return MOUNTAINS;
        case MapStatus.GOLF_COURSES: return GOLF_COURSES;
        case MapStatus.HOSPITALS: return HOSPITALS;
        case MapStatus.DOG_PARKS: return DOG_PARKS;
        case MapStatus.LIBRARIES: return LIBRARIES;
        case MapStatus.FARMERS_MARKETS: return FARMERS_MARKETS;
        case MapStatus.FOREIGN_CONSULATES: return FOREIGN_CONSULATES;
        default: return [];
    }
}

export function landmarkMarkerStyle(layer: LandmarkLayer) {
    return {
        background: LANDMARK_COLORS[layer],
        ...SHAPE_STYLES[LANDMARK_SHAPES[layer]],
    };
}
