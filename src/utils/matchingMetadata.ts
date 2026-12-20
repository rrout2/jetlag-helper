import type { MapStatusType } from "../consts/mapLayers.ts";
import { isGeoPoint } from "./geoPoint.ts";
import { isLandmarkLayer } from "./landmarkLayers.ts";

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
    /**
     * Revision of the exact dataset used to finalize this selection. Missing
     * on legacy saves means unknown, never a guessed revision.
     */
    revision?: string | null;
};

type MatchingMetadataInput = Omit<MatchingMetadata, "anchor" | "revision"> & {
    anchor: MatchingAnchor | null;
    revision?: string | null;
};

function isCategory(value: unknown): value is MapStatusType {
    return isLandmarkLayer(value);
}

export function isMatchingMetadata(value: unknown): value is MatchingMetadata {
    const metadata = value as MatchingMetadata | null;
    return metadata !== null && typeof metadata === "object" &&
        isCategory(metadata.category) &&
        typeof metadata.sourceKey === "string" &&
        metadata.sourceKey.length > 0 &&
        typeof metadata.label === "string" &&
        (metadata.anchor === null || isGeoPoint(metadata.anchor)) &&
        // Stored metadata stays permissive so legacy saves keep loading; the
        // external link codec (shareLinks.isRevision) enforces stricter bounds.
        (metadata.revision === undefined ||
            metadata.revision === null ||
            (typeof metadata.revision === "string" && metadata.revision.trim().length > 0));
}

/**
 * Recorded clues keep their original metadata shape; the map revision is for
 * finalizing awaiting questions and their frozen link payloads.
 */
export function matchingMetadataForClue(metadata: MatchingMetadata): MatchingMetadata {
    return {
        category: metadata.category,
        sourceKey: metadata.sourceKey,
        label: metadata.label,
        anchor: metadata.anchor,
    };
}

/** Capture the configuration so later edits to the panel cannot change it. */
export function createMatchingMetadata({
    category,
    sourceKey,
    label,
    anchor,
    revision,
}: MatchingMetadataInput): MatchingMetadata {
    return {
        category,
        sourceKey,
        label,
        anchor: anchor === null
            ? null
            : { longitude: anchor.longitude, latitude: anchor.latitude },
        ...(revision === undefined ? {} : { revision }),
    };
}
