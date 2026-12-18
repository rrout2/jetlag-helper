import type { MapCoordinates } from "../consts/coordinates.ts";
import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import { areaContains, type Area } from "./clues.ts";
import {
    districtLabel,
    districtNumber,
    districtNumberFromKey,
    districtSourceKey,
    type DistrictFeature,
} from "./districtMatching.ts";
import { isArea } from "./geoJson.ts";
import { isGeoPoint, type GeoPoint } from "./geoPoint.ts";
import { landmarkSourceKey, pointDistanceMiles } from "./landmarkMatching.ts";

/**
 * Pure Matching map assistance for the Hider.
 *
 * A Matching question is only comparable when both devices have the same map
 * data revision for the relevant landmark category or district boundaries.
 * Revisions are derived from the data actually used to finalize the selection,
 * so unrelated categories and boundary metadata never change compatibility.
 * The Hider's location and match stay local; this module only prepares the
 * suggestion, renderable features and an explanation for inconclusive cases.
 */

export type MatchingDataRevision = string;

export type MatchingDistrictsInput =
    | readonly DistrictFeature[]
    | { readonly features: readonly DistrictFeature[] }
    | null
    | undefined;

export type MatchingMapData = {
    /** Landmarks for the question's category, when it is a landmark category. */
    landmarks?: readonly MapCoordinates[] | null;
    /** Supervisor district features, when the question is a district category. */
    districts?: MatchingDistrictsInput;
};

export type MatchingSelection = {
    category: MapStatusType;
    sourceKey: string;
    label?: string;
};

export type RenderableLandmarkFeature = {
    kind: "landmark";
    category: MapStatusType;
    sourceKey: string;
    label: string;
    point: GeoPoint;
    /** True for the Seeker's finalized landmark selection. */
    selected: boolean;
};

export type RenderableDistrictFeature = {
    kind: "district";
    category: typeof MapStatus.SUPERVISOR_DISTRICTS;
    sourceKey: string;
    label: string;
    districtNumber: number;
    geometry: Area;
    /** True for the Seeker's finalized district selection. */
    selected: boolean;
};

export type RenderableMatchingFeature =
    | RenderableLandmarkFeature
    | RenderableDistrictFeature;

export type MatchingResolutionProblem =
    | "unsupported-category"
    | "missing-map-data"
    | "unresolved-selection";

export type MatchingSelectionResolution = {
    category: MapStatusType;
    /** Readable Seeker selection, kept even when local resolution fails. */
    label: string;
    /** The exact selected local feature, or null when it cannot be resolved. */
    selection: RenderableMatchingFeature | null;
    /** Relevant local features for the map, marked for the Seeker's selection. */
    features: RenderableMatchingFeature[];
    problem: MatchingResolutionProblem | null;
};

export type MatchingSuggestion = "same" | "different";

export type MatchingAssistanceReason =
    | MatchingResolutionProblem
    | "missing-pin"
    | "unknown-revision"
    | "revision-mismatch"
    | "tied-nearest-landmarks"
    | "shared-district-boundary"
    | "outside-district-coverage";

export type MatchingAssistance = {
    suggestion: MatchingSuggestion | null;
    /** True whenever no suggestion is available and the Hider must choose. */
    requiresManualChoice: boolean;
    reason: MatchingAssistanceReason | null;
    /** Why no suggestion is available, or null when one is suggested. */
    explanation: string | null;
    category: MapStatusType;
    label: string;
    selection: RenderableMatchingFeature | null;
    features: RenderableMatchingFeature[];
    hiderMatch: RenderableMatchingFeature | null;
    questionRevision: MatchingDataRevision | null;
    localRevision: MatchingDataRevision | null;
};

export type MatchingAssistanceInput = {
    category: MapStatusType;
    sourceKey: string;
    label?: string;
    /** Revision captured when the Seeker finalized the question, or null. */
    questionRevision: MatchingDataRevision | null;
    mapData: MatchingMapData;
    /** The Hider's confirmed private location, or null when none is saved. */
    hiderPoint: GeoPoint | null;
};

type NormalizedLandmark = {
    kind: "landmark";
    category: MapStatusType;
    sourceKey: string;
    label: string;
    point: GeoPoint;
    rawName: string | null;
};

type NormalizedDistrict = {
    kind: "district";
    category: typeof MapStatus.SUPERVISOR_DISTRICTS;
    sourceKey: string;
    label: string;
    districtNumber: number;
    geometry: Area;
};

type NormalizedFeature = NormalizedLandmark | NormalizedDistrict;

type CategoryData =
    | { kind: "landmarks"; category: MapStatusType; entries: NormalizedLandmark[] }
    | {
          kind: "districts";
          category: typeof MapStatus.SUPERVISOR_DISTRICTS;
          entries: NormalizedDistrict[];
      }
    | { kind: "unsupported-category" }
    | { kind: "missing-map-data" };

type HiderMatchResult = {
    matchKey: string | null;
    problem:
        | "tied-nearest-landmarks"
        | "shared-district-boundary"
        | "outside-district-coverage"
        | null;
    tiedLabels: string[];
};

export function isMatchingDataRevision(value: unknown): value is MatchingDataRevision {
    return typeof value === "string" && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function isLandmarkMatchingCategory(category: MapStatusType): boolean {
    return Number.isInteger(category) &&
        category >= MapStatus.AQUARIUM &&
        category <= MapStatus.FOREIGN_CONSULATES &&
        category !== MapStatus.SUPERVISOR_DISTRICTS;
}

function districtFeatures(
    input: MatchingDistrictsInput
): readonly DistrictFeature[] | null {
    if (Array.isArray(input)) return input as readonly DistrictFeature[];
    if (isRecord(input) && Array.isArray(input.features)) {
        return input.features as readonly DistrictFeature[];
    }
    return null;
}

function normalizeLandmarks(
    category: MapStatusType,
    landmarks: readonly MapCoordinates[] | null | undefined
): NormalizedLandmark[] | null {
    if (!isLandmarkMatchingCategory(category)) return null;
    if (!Array.isArray(landmarks) || landmarks.length === 0) return null;

    const entries: NormalizedLandmark[] = [];
    const seenKeys = new Set<string>();
    for (const landmark of landmarks) {
        if (!isRecord(landmark)) return null;
        const { name } = landmark as { name?: unknown };
        if (name !== undefined && typeof name !== "string") return null;
        if (!isGeoPoint(landmark)) return null;

        const point: GeoPoint = {
            longitude: landmark.longitude,
            latitude: landmark.latitude,
        };
        const sourceKey = landmarkSourceKey(category, point);
        if (seenKeys.has(sourceKey)) return null;
        seenKeys.add(sourceKey);

        const rawName = typeof name === "string" ? name : null;
        entries.push({
            kind: "landmark",
            category,
            sourceKey,
            label: rawName?.trim() || "Landmark",
            point,
            rawName,
        });
    }
    return entries;
}

function normalizeDistricts(input: MatchingDistrictsInput): NormalizedDistrict[] | null {
    const features = districtFeatures(input);
    if (!features || features.length === 0) return null;

    const entries: NormalizedDistrict[] = [];
    const seenNumbers = new Set<number>();
    for (const feature of features) {
        if (!isRecord(feature)) return null;
        const number = districtNumber(feature as DistrictFeature);
        if (number === null || seenNumbers.has(number)) return null;
        const geometry = feature.geometry;
        if (!isArea(geometry)) return null;
        seenNumbers.add(number);
        entries.push({
            kind: "district",
            category: MapStatus.SUPERVISOR_DISTRICTS,
            sourceKey: districtSourceKey(number),
            label: districtLabel(number),
            districtNumber: number,
            geometry,
        });
    }
    return entries.sort((a, b) => a.districtNumber - b.districtNumber);
}

function loadCategoryData(
    category: MapStatusType,
    mapData: MatchingMapData | null | undefined
): CategoryData {
    if (category === MapStatus.SUPERVISOR_DISTRICTS) {
        const entries = normalizeDistricts(mapData?.districts);
        return entries
            ? { kind: "districts", category, entries }
            : { kind: "missing-map-data" };
    }
    if (!isLandmarkMatchingCategory(category)) {
        return { kind: "unsupported-category" };
    }
    const entries = normalizeLandmarks(category, mapData?.landmarks);
    return entries
        ? { kind: "landmarks", category, entries }
        : { kind: "missing-map-data" };
}

function compareCanonical(a: unknown, b: unknown): number {
    const left = JSON.stringify(a);
    const right = JSON.stringify(b);
    return left < right ? -1 : left > right ? 1 : 0;
}

function hex(value: number): string {
    return (value >>> 0).toString(16).padStart(8, "0");
}

function hashRevision(canonical: string): MatchingDataRevision {
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let index = 0; index < canonical.length; index += 1) {
        const code = canonical.charCodeAt(index);
        first = Math.imul(first ^ code, 0x01000193) >>> 0;
        second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
        second = (second ^ (second >>> 13)) >>> 0;
    }
    second = Math.imul(second ^ canonical.length, 0x27d4eb2d) >>> 0;
    return `m1-${hex(first)}${hex(second)}`;
}

function revisionFromData(data: CategoryData): MatchingDataRevision | null {
    if (data.kind === "landmarks") {
        const records = data.entries
            .map(({ point, rawName }) => [point.longitude, point.latitude, rawName])
            .sort(compareCanonical);
        return hashRevision(
            `landmark-v1\0${data.category}\0${JSON.stringify(records)}`
        );
    }
    if (data.kind === "districts") {
        const records = data.entries.map(
            ({ districtNumber: number, geometry }) => [number, geometry]
        );
        return hashRevision(`district-v1\0${JSON.stringify(records)}`);
    }
    return null;
}

/** Revision of one landmark category, or null when its data is unusable. */
export function captureLandmarkMatchingRevision(
    category: MapStatusType,
    landmarks: readonly MapCoordinates[] | null | undefined
): MatchingDataRevision | null {
    if (!isLandmarkMatchingCategory(category)) return null;
    const entries = normalizeLandmarks(category, landmarks);
    return entries
        ? revisionFromData({ kind: "landmarks", category, entries })
        : null;
}

/** Revision of the supervisor district boundaries, or null when unusable. */
export function captureDistrictMatchingRevision(
    districts: MatchingDistrictsInput
): MatchingDataRevision | null {
    const entries = normalizeDistricts(districts);
    return entries
        ? revisionFromData({
              kind: "districts",
              category: MapStatus.SUPERVISOR_DISTRICTS,
              entries,
          })
        : null;
}

/**
 * Capture the map data revision for a Matching selection's category. The
 * Seeker can call this with the exact dataset used to finalize the selection
 * (including a manual override) and carry the result on the question.
 */
export function captureMatchingRevision(
    category: MapStatusType,
    mapData: MatchingMapData | null | undefined
): MatchingDataRevision | null {
    return revisionFromData(loadCategoryData(category, mapData));
}

/**
 * Capture a revision only when the finalized selection resolves in the given
 * map data, including a manual override. Use this before claiming a known
 * revision on a new question link.
 */
export function captureMatchingSelectionRevision(
    selection: MatchingSelection,
    mapData: MatchingMapData | null | undefined
): MatchingDataRevision | null {
    const data = loadCategoryData(selection.category, mapData);
    if (data.kind !== "landmarks" && data.kind !== "districts") return null;
    const resolves = data.entries.some(
        (entry) => entry.sourceKey === selection.sourceKey
    );
    return resolves ? revisionFromData(data) : null;
}

function selectionLabel(
    selection: MatchingSelection,
    resolved: RenderableMatchingFeature | null
): string {
    const explicit = selection.label?.trim();
    if (explicit) return explicit;
    if (resolved) return resolved.label;
    const district = districtNumberFromKey(selection.sourceKey);
    return district === null ? "Matching selection" : districtLabel(district);
}

function renderFeature(
    entry: NormalizedFeature,
    selected: boolean
): RenderableMatchingFeature {
    if (entry.kind === "landmark") {
        return {
            kind: "landmark",
            category: entry.category,
            sourceKey: entry.sourceKey,
            label: entry.label,
            point: entry.point,
            selected,
        };
    }
    return {
        kind: "district",
        category: entry.category,
        sourceKey: entry.sourceKey,
        label: entry.label,
        districtNumber: entry.districtNumber,
        geometry: entry.geometry,
        selected,
    };
}

function resolveFromData(
    selection: MatchingSelection,
    data: CategoryData
): MatchingSelectionResolution {
    if (data.kind === "unsupported-category") {
        return {
            category: selection.category,
            label: selectionLabel(selection, null),
            selection: null,
            features: [],
            problem: "unsupported-category",
        };
    }
    if (data.kind === "missing-map-data") {
        return {
            category: selection.category,
            label: selectionLabel(selection, null),
            selection: null,
            features: [],
            problem: "missing-map-data",
        };
    }

    const selectedEntry = data.entries.find(
        (entry) => entry.sourceKey === selection.sourceKey
    ) ?? null;
    const features = data.entries.map((entry) =>
        renderFeature(entry, entry.sourceKey === selectedEntry?.sourceKey)
    );
    const selectedFeature = selectedEntry
        ? features.find((feature) => feature.sourceKey === selectedEntry.sourceKey) ?? null
        : null;

    return {
        category: selection.category,
        label: selectionLabel(selection, selectedFeature),
        selection: selectedFeature,
        features,
        problem: selectedFeature ? null : "unresolved-selection",
    };
}

/**
 * Resolve the Seeker's exact finalized selection against local map data and
 * list the relevant features for rendering. Never substitutes another feature.
 */
export function resolveMatchingSelection(
    selection: MatchingSelection,
    mapData: MatchingMapData | null | undefined
): MatchingSelectionResolution {
    return resolveFromData(selection, loadCategoryData(selection.category, mapData));
}

function findHiderMatch(
    data: CategoryData,
    hiderPoint: GeoPoint
): HiderMatchResult {
    if (data.kind === "landmarks") {
        let nearestDistance = Number.POSITIVE_INFINITY;
        let nearest: NormalizedLandmark[] = [];
        for (const entry of data.entries) {
            const distance = pointDistanceMiles(hiderPoint, entry.point);
            if (distance < nearestDistance) {
                nearestDistance = distance;
                nearest = [entry];
            } else if (distance === nearestDistance) {
                nearest.push(entry);
            }
        }
        if (nearest.length > 1) {
            return {
                matchKey: null,
                problem: "tied-nearest-landmarks",
                tiedLabels: nearest.map((entry) => entry.label),
            };
        }
        return {
            matchKey: nearest[0]?.sourceKey ?? null,
            problem: null,
            tiedLabels: [],
        };
    }
    if (data.kind === "districts") {
        const containing = data.entries.filter((entry) =>
            areaContains(entry.geometry, hiderPoint)
        );
        if (containing.length === 0) {
            return {
                matchKey: null,
                problem: "outside-district-coverage",
                tiedLabels: [],
            };
        }
        if (containing.length > 1) {
            return {
                matchKey: null,
                problem: "shared-district-boundary",
                tiedLabels: containing.map((entry) => entry.label),
            };
        }
        return {
            matchKey: containing[0].sourceKey,
            problem: null,
            tiedLabels: [],
        };
    }
    return { matchKey: null, problem: null, tiedLabels: [] };
}

function labelList(labels: readonly string[]): string {
    if (labels.length <= 1) return labels[0] ?? "another feature";
    return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/**
 * Evaluate Matching map assistance for one question and one confirmed Hider
 * location. Suggestions require matching revisions, an exact resolvable
 * selection and an unambiguous Hider match; otherwise the result explains why
 * the Hider must choose Same or Different manually.
 */
export function evaluateMatchingAssistance(
    input: MatchingAssistanceInput
): MatchingAssistance {
    const data = loadCategoryData(input.category, input.mapData);
    const resolution = resolveFromData(
        {
            category: input.category,
            sourceKey: input.sourceKey,
            label: input.label,
        },
        data
    );
    const localRevision = revisionFromData(data);
    const questionRevision = isMatchingDataRevision(input.questionRevision)
        ? input.questionRevision
        : null;
    const hiderPoint = isGeoPoint(input.hiderPoint) ? input.hiderPoint : null;
    const hiderResult =
        hiderPoint !== null && (data.kind === "landmarks" || data.kind === "districts")
            ? findHiderMatch(data, hiderPoint)
            : { matchKey: null, problem: null, tiedLabels: [] };
    const hiderMatch = hiderResult.matchKey === null
        ? null
        : resolution.features.find(
              (feature) => feature.sourceKey === hiderResult.matchKey
          ) ?? null;

    const base = {
        category: input.category,
        label: resolution.label,
        selection: resolution.selection,
        features: resolution.features,
        hiderMatch,
        questionRevision,
        localRevision,
    };

    const inconclusive = (
        reason: MatchingAssistanceReason,
        explanation: string
    ): MatchingAssistance => ({
        ...base,
        suggestion: null,
        requiresManualChoice: true,
        reason,
        explanation,
    });

    if (data.kind === "unsupported-category") {
        return inconclusive(
            "unsupported-category",
            "This Matching category is not supported by map assistance. Choose Same or Different manually."
        );
    }
    if (hiderPoint === null) {
        return inconclusive(
            "missing-pin",
            "Add and confirm your Hider location to get a Matching suggestion. You can still choose Same or Different manually."
        );
    }
    if (data.kind === "missing-map-data" || localRevision === null) {
        return inconclusive(
            "missing-map-data",
            "Matching map data for this question is missing or unusable. Choose Same or Different manually."
        );
    }
    if (questionRevision === null) {
        return inconclusive(
            "unknown-revision",
            "The map data revision for this question is unknown, so it cannot be compared with this device's map data. Choose Same or Different manually."
        );
    }
    if (questionRevision !== localRevision) {
        return inconclusive(
            "revision-mismatch",
            "This device's Matching map data is a different revision from the map used to finalize the question. Choose Same or Different manually."
        );
    }
    if (resolution.problem === "unresolved-selection") {
        return inconclusive(
            "unresolved-selection",
            `The Seeker's selection "${resolution.label}" could not be found in this map data. Choose Same or Different manually.`
        );
    }
    if (hiderResult.problem === "tied-nearest-landmarks") {
        return inconclusive(
            "tied-nearest-landmarks",
            `More than one landmark is equally near your Hider location: ${labelList(hiderResult.tiedLabels)}. Choose Same or Different manually.`
        );
    }
    if (hiderResult.problem === "shared-district-boundary") {
        return inconclusive(
            "shared-district-boundary",
            `Your Hider location is on a boundary shared by ${labelList(hiderResult.tiedLabels)}. Choose Same or Different manually.`
        );
    }
    if (hiderResult.problem === "outside-district-coverage") {
        return inconclusive(
            "outside-district-coverage",
            "Your Hider location is outside the Matching district boundaries. Choose Same or Different manually."
        );
    }

    const selected = resolution.selection;
    if (selected === null || hiderResult.matchKey === null) {
        return inconclusive(
            "missing-map-data",
            "Matching map data for this question is missing or unusable. Choose Same or Different manually."
        );
    }

    return {
        ...base,
        suggestion: selected.sourceKey === hiderResult.matchKey
            ? "same"
            : "different",
        requiresManualChoice: false,
        reason: null,
        explanation: null,
    };
}
