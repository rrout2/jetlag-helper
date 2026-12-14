import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import type { Clue, CluePoint } from "./clues.ts";
import { districtNumberFromKey } from "./districtMatching.ts";
import { isLandmarkLayer } from "./landmarkLayers.ts";
import type { MatchingMetadata } from "./matchingMetadata.ts";
import type { ConfiguredQuestion } from "./questionOutcome.ts";
import {
    DEFAULT_THERMOMETER_TARGET,
    type ThermometerDraft,
} from "./thermometerQuestion.ts";

type MatchingClue = Extract<Clue, { kind: "matching" | "thermometer" | "legacy" }>;
type ThermometerClue = Extract<Clue, { kind: "matching" | "thermometer" | "legacy" }>;

export type MatchingEditState = {
    category: MapStatusType | null;
    anchor: CluePoint | null;
    sourceKey: string | null;
};

function clonePoint(point: CluePoint): CluePoint {
    return { longitude: point.longitude, latitude: point.latitude };
}

/** A landmark key carries its coordinates, so an old clue still has a search point. */
function pointFromLandmarkKey(sourceKey: string | undefined): CluePoint | null {
    const match = /^landmark:\d+:(-?[\d.]+):(-?[\d.]+)$/.exec(sourceKey ?? "");
    if (!match) return null;
    const longitude = Number(match[1]);
    const latitude = Number(match[2]);
    return Number.isFinite(longitude) && Number.isFinite(latitude)
        ? { longitude, latitude }
        : null;
}

function matchingMetadataFor(clue: MatchingClue): MatchingMetadata | null {
    if (clue.kind !== "matching") return null;
    if (clue.matching) return clue.matching;
    if (!clue.sourceKey) return null;

    const district = districtNumberFromKey(clue.sourceKey);
    if (district !== null) {
        return {
            category: MapStatus.SUPERVISOR_DISTRICTS,
            sourceKey: clue.sourceKey,
            label: clue.label,
            anchor: clue.location ? clonePoint(clue.location.point) : null,
        };
    }

    const landmark = /^landmark:(\d+):/.exec(clue.sourceKey);
    const category = landmark ? Number(landmark[1]) : null;
    if (category === null || !isLandmarkLayer(category)) return null;
    return {
        category,
        sourceKey: clue.sourceKey,
        label: clue.label,
        anchor: clue.location ? clonePoint(clue.location.point) : null,
    };
}

/**
 * Reopen a recorded Matching clue exactly as it was configured. Older clues
 * saved before matching metadata existed still reveal their category from the
 * stable source key, so they remain correctable instead of becoming read-only.
 */
export function matchingEditState(clue: MatchingClue): MatchingEditState {
    if (clue.kind !== "matching") {
        return { category: null, anchor: null, sourceKey: null };
    }
    const metadata = matchingMetadataFor(clue);
    return metadata
        ? {
            category: metadata.category,
            anchor: metadata.anchor
                ? clonePoint(metadata.anchor)
                : pointFromLandmarkKey(metadata.sourceKey),
            sourceKey: metadata.sourceKey,
        }
        : {
            category: null,
            anchor: clue.location
                ? clonePoint(clue.location.point)
                : pointFromLandmarkKey(clue.sourceKey),
            sourceKey: clue.sourceKey ?? null,
        };
}

export function thermometerEditState(clue: ThermometerClue): ThermometerDraft {
    if (clue.kind !== "thermometer") {
        return {
            kind: "thermometer",
            start: null,
            finish: null,
            target: DEFAULT_THERMOMETER_TARGET,
        };
    }
    if (clue.thermometer) {
        return {
            kind: "thermometer",
            start: clonePoint(clue.thermometer.start),
            finish: clonePoint(clue.thermometer.finish),
            target: String(clue.thermometer.target),
        };
    }
    return {
        kind: "thermometer",
        start: null,
        finish: clue.location ? clonePoint(clue.location.point) : null,
        target: DEFAULT_THERMOMETER_TARGET,
    };
}

/**
 * Merge a corrected configuration into the clue it came from. The clue keeps
 * its id, answer, enabled state and answer timestamp, so saving cannot create a
 * second answer or move the correction in the chronological history.
 */
export function applyQuestionEdit(
    clue: Clue,
    question: ConfiguredQuestion,
    answer: Clue["answer"] = clue.answer
): Clue {
    const base = { ...clue, answer };

    if (clue.kind === "radar" && question.kind === "radar") {
        return {
            ...base,
            kind: "radar",
            center: clonePoint(question.center),
            radiusMiles: question.radiusMiles,
        };
    }

    if (clue.kind === "matching" && question.kind === "matching") {
        return {
            ...base,
            kind: "matching",
            label: question.label?.trim() || clue.label,
            area: question.area,
            sourceKey: question.sourceKey,
            location: question.location,
            matching: question.matching,
        };
    }

    if (clue.kind === "thermometer" && question.kind === "thermometer") {
        return {
            ...base,
            kind: "thermometer",
            label: question.label?.trim() || clue.label,
            area: question.area,
            sourceKey: question.sourceKey,
            location: question.location,
            thermometer: question.thermometer,
        };
    }

    return clue;
}
