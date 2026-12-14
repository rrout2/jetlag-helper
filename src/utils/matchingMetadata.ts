import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";

/**
 * Matching is configured from a location plus a selected category occurrence.
 * The draft only holds what the panel needs to reopen; recorded clues and
 * pending questions also keep this metadata so a later edit can restore the
 * same category and selection instead of guessing from the painted region.
 */

export type MatchingAnchor = {
    longitude: number;
    latitude: number;
};

export type MatchingMetadata = {
    category: MapStatusType;
    /** Stable occurrence key, such as `district-9` or a landmark key. */
    sourceKey: string;
    label: string;
    /** The search point the selection was made from, when one was captured. */
    anchor: MatchingAnchor | null;
};

type MatchingMetadataInput = Omit<MatchingMetadata, "anchor"> & {
    anchor: MatchingAnchor | null;
};

function isPoint(value: unknown): value is MatchingAnchor {
    const point = value as MatchingAnchor | null;
    return point !== null && typeof point === "object" &&
        Number.isFinite(point.longitude) && Number.isFinite(point.latitude);
}

function isCategory(value: unknown): value is MapStatusType {
    return typeof value === "number" &&
        Number.isInteger(value) &&
        value >= MapStatus.AQUARIUM &&
        value <= MapStatus.FOREIGN_CONSULATES;
}

export function isMatchingMetadata(value: unknown): value is MatchingMetadata {
    const metadata = value as MatchingMetadata | null;
    return metadata !== null && typeof metadata === "object" &&
        isCategory(metadata.category) &&
        typeof metadata.sourceKey === "string" &&
        metadata.sourceKey.length > 0 &&
        typeof metadata.label === "string" &&
        (metadata.anchor === null || isPoint(metadata.anchor));
}

/** Capture the configuration so later edits to the panel cannot change it. */
export function createMatchingMetadata({
    category,
    sourceKey,
    label,
    anchor,
}: MatchingMetadataInput): MatchingMetadata {
    return {
        category,
        sourceKey,
        label,
        anchor: anchor === null
            ? null
            : { longitude: anchor.longitude, latitude: anchor.latitude },
    };
}
