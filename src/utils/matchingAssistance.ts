import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import { areaContains, type Area } from "./clues.ts";
import { districtLabel, districtNumberFromKey } from "./districtMatching.ts";
import { isGeoPoint, type GeoPoint } from "./geoPoint.ts";
import { pointDistanceMiles } from "./landmarkMatching.ts";
import {
    loadCategoryData,
    type CategoryData,
    type MatchingMapData,
    type MatchingSelection,
    type NormalizedFeature,
    type NormalizedLandmark,
} from "./matchingData.ts";
import {
    isMatchingDataRevision,
    revisionFromData,
    type MatchingDataRevision,
} from "./matchingRevision.ts";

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

type HiderMatchResult = {
    matchKey: string | null;
    problem:
        | "tied-nearest-landmarks"
        | "shared-district-boundary"
        | "outside-district-coverage"
        | null;
    tiedLabels: string[];
};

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
