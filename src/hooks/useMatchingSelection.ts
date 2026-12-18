import { useMemo } from "react";
import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import type { CluePoint } from "../utils/clues.ts";
import {
    districtCandidate,
    districtCandidateForSelection,
} from "../utils/districtMatching.ts";
import type { LandmarkGroup } from "./useMapLayers.ts";
import {
    candidateForSelection,
    nearestCandidate,
    type MatchingCandidate,
} from "../utils/landmarkMatching.ts";
import { captureMatchingSelectionRevision } from "../utils/matchingAssistance.ts";
import { createMatchingMetadata } from "../utils/matchingMetadata.ts";
import type { ConfiguredQuestion } from "../utils/questionOutcome.ts";
import type { FeatureCollection } from "geojson";

type MatchingSelectionInput = {
    supDistrictData: FeatureCollection | null;
    category: MapStatusType | null;
    anchor: CluePoint | null;
    chosenKey: string | null;
    layerGroups: readonly LandmarkGroup[];
};

/**
 * The proposed landmark or district for Ask → Matching. Districts are chosen by
 * containment; landmarks by nearest point, unless the seeker tapped a marker.
 * An override survives reloads but never outlives its category.
 */
export function useMatchingSelection({
    supDistrictData,
    category,
    anchor,
    chosenKey,
    layerGroups,
}: MatchingSelectionInput) {
    const matchingGroup = useMemo(
        () => category === null
            ? null
            : layerGroups.find(({ layer }) => layer === category) ?? null,
        [layerGroups, category]
    );
    const isDistrict = category === MapStatus.SUPERVISOR_DISTRICTS;

    const nearest = useMemo<MatchingCandidate | null>(() => {
        // Districts are selected by containment; there is no nearest feature.
        if (isDistrict) {
            return supDistrictData
                ? districtCandidate(supDistrictData.features, anchor)
                : null;
        }
        return matchingGroup
            ? nearestCandidate(
                matchingGroup.layer,
                matchingGroup.points,
                matchingGroup.cells,
                anchor
            )
            : null;
    }, [isDistrict, supDistrictData, anchor, matchingGroup]);

    const selection = useMemo<MatchingCandidate | null>(() => {
        if (isDistrict) {
            if (chosenKey === null) return nearest;
            return supDistrictData
                ? districtCandidateForSelection(
                    supDistrictData.features,
                    anchor,
                    chosenKey
                ) ?? nearest
                : nearest;
        }
        if (!matchingGroup || chosenKey === null) return nearest;
        // Fall back to the nearest landmark when the saved marker is gone.
        return candidateForSelection(
            matchingGroup.layer,
            matchingGroup.points,
            matchingGroup.cells,
            anchor,
            chosenKey
        ) ?? nearest;
    }, [isDistrict, supDistrictData, matchingGroup, anchor, chosenKey, nearest]);

    const isOverridden = selection !== null &&
        (nearest === null || selection.sourceKey !== nearest.sourceKey);

    const question = useMemo<ConfiguredQuestion | null>(() => {
        if (!selection) return null;
        const revision = captureMatchingSelectionRevision(
            {
                category: selection.layer,
                sourceKey: selection.sourceKey,
                label: selection.label,
            },
            isDistrict
                ? { districts: supDistrictData }
                : { landmarks: matchingGroup?.points ?? null }
        );
        return {
            kind: "matching",
            area: selection.area,
            label: selection.label,
            sourceKey: selection.sourceKey,
            location: anchor
                ? { point: anchor, label: "Search point" }
                : undefined,
            matching: createMatchingMetadata({
                category: selection.layer,
                sourceKey: selection.sourceKey,
                label: selection.label,
                anchor,
                revision,
            }),
        };
    }, [selection, anchor, isDistrict, supDistrictData, matchingGroup]);

    return {
        isDistrict,
        matchingGroup,
        nearest,
        selection,
        isOverridden,
        question,
    };
}
