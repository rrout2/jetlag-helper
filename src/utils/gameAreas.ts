import { bbox, bboxPolygon, difference, feature, featureCollection } from "@turf/turf";
import { buildClueHistory, type ClueHistory } from "./clueHistory.ts";
import {
    alignArea,
    areaBounds,
    remainingFraction,
    searchAreaForClues,
    type Area,
    type Clue,
} from "./clues.ts";

/**
 * Everything the map and the result surfaces derive from the recorded clues:
 * the possible area, how much of the city it is, the darkened remainder and the
 * chronological history. Kept out of the component so the deduction can be
 * checked with independent geometry.
 */

export type GameAreas = {
    searchArea: Area | null;
    /** Share of the original playable area still possible, or null on conflict. */
    remaining: number | null;
    /** The part of the city no longer possible, or null when nothing changed. */
    eliminated: Area | null;
    history: ClueHistory | null;
    conflictCauseId: string | null;
    conflictingClueIds: string[];
    hasActiveClues: boolean;
    /** What an archive records: zero when the answers conflict. */
    archivedRemainingFraction: number | null;
};

export function deriveGameAreas(
    clues: readonly Clue[],
    playableArea: Area
): GameAreas {
    const { area: searchArea } = searchAreaForClues(clues, playableArea);
    const remaining = remainingFraction(playableArea, searchArea);
    const hasActiveClues = clues.some(({ enabled }) => enabled);
    // Clip the coastline only once. Subtracting an already clipped search area
    // leaves thin strips where a radar circle crosses a diagonal shore.
    const mask = searchArea && hasActiveClues
        ? searchAreaForClues(clues, bboxPolygon(bbox(playableArea)).geometry).area
        : null;
    const eliminated = mask
        ? difference(featureCollection([
            feature(alignArea(playableArea)),
            feature(mask),
        ]))?.geometry ?? null
        : null;
    const history = buildClueHistory(clues, playableArea);
    return {
        searchArea,
        remaining,
        eliminated,
        history,
        conflictCauseId: history.conflictClueId,
        conflictingClueIds: history.conflictingClueIds,
        hasActiveClues,
        archivedRemainingFraction: remaining ?? (history.conflictClueId !== null ? 0 : null),
    };
}

/** Fit every remaining region; an empty result has no bounds to fit. */
export function remainingBounds(searchArea: Area | null) {
    return searchArea ? areaBounds(searchArea) : null;
}
