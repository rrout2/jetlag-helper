import {
    areaFraction,
    remainingFraction,
    searchAreaForClues,
    type Area,
    type Clue,
} from "./clues.ts";

export type ClueHistoryEntry = {
    clue: Clue;
    /** 1-based position in answer order, oldest first. */
    order: number;
    /** Share of the immediately preceding possible area this clue removed. */
    eliminatedFraction: number | null;
    /** Share of the original playable area still possible after this clue. */
    remainingFraction: number | null;
    /** True when this is the first enabled clue that leaves no possible area. */
    conflictCause: boolean;
};

export type ClueHistory = {
    /** Newest answer first, for the clue log. */
    newestFirst: ClueHistoryEntry[];
    /** Oldest answer first, for numeric checks and conflict causes. */
    chronological: ClueHistoryEntry[];
    /** Share of the original playable area still possible after every clue. */
    remainingFraction: number | null;
    /** The first enabled clue in answer order that emptied the area. */
    conflictClueId: string | null;
    /**
     * Enabled clues whose removal restores a possible area. When the area is
     * already empty, these are the corrections that can clear the warning.
     */
    conflictingClueIds: string[];
};

function answeredTime(clue: Clue): number {
    const time = clue.answeredAt ? Date.parse(clue.answeredAt) : Number.NaN;
    // Legacy clues predate timestamps and sit before every timed answer.
    return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

/**
 * Clues in the order their answers were recorded. Array position breaks ties
 * and keeps loads without timestamps stable.
 */
export function cluesInAnswerOrder(clues: readonly Clue[]): Clue[] {
    return clues
        .map((clue, index) => ({ clue, index }))
        .sort((left, right) =>
            answeredTime(left.clue) - answeredTime(right.clue) || left.index - right.index
        )
        .map(({ clue }) => clue);
}

function remainingAfter(playableArea: Area, area: Area | null): number | null {
    // Once an enabled clue empties the area, zero is known even though there
    // is no geometry left to measure.
    return area === null ? 0 : remainingFraction(playableArea, area);
}

/**
 * Enabled clues that individually hold an empty area together. A clue is
 * conflicting when removing it restores a possible area, so correcting that
 * clue clears the warning. Clues that only arrive after the area emptied, or
 * that are redundant within a larger disagreement, are not blamed.
 */
export function findConflictingClues(
    clues: readonly Clue[],
    playableArea: Area
): string[] {
    // The question only has an answer while the whole set is contradictory.
    if (searchAreaForClues(clues, playableArea).area !== null) return [];

    return cluesInAnswerOrder(clues)
        .filter((clue) => clue.enabled)
        .filter((clue) =>
            searchAreaForClues(
                clues.filter((candidate) => candidate.id !== clue.id),
                playableArea
            ).area !== null
        )
        .map((clue) => clue.id);
}

/**
 * Replay enabled clues in chronological answer order. Every impact uses the
 * area that was possible immediately before that answer, so reversing,
 * disabling or deleting one clue recalculates it and every later impact.
 */
export function buildClueHistory(
    clues: readonly Clue[],
    playableArea: Area
): ClueHistory {
    const ordered = cluesInAnswerOrder(clues);
    const applied: Clue[] = [];
    let current: Area | null = playableArea;
    let conflictClueId: string | null = null;

    const chronological = ordered.map((clue, index): ClueHistoryEntry => {
        const entry: ClueHistoryEntry = {
            clue,
            order: index + 1,
            eliminatedFraction: null,
            remainingFraction: remainingAfter(playableArea, current),
            conflictCause: false,
        };

        if (clue.enabled) {
            const previous = current;
            const next = previous === null
                ? null
                : searchAreaForClues([...applied, clue], playableArea).area;
            if (previous === null) {
                entry.eliminatedFraction = null;
            } else if (next === null) {
                entry.eliminatedFraction = 1;
            } else {
                const survived = areaFraction(previous, next);
                entry.eliminatedFraction = survived === null ? null : 1 - survived;
            }
            entry.remainingFraction = remainingAfter(playableArea, next);
            entry.conflictCause = previous !== null && next === null;
            if (entry.conflictCause && conflictClueId === null) {
                conflictClueId = clue.id;
            }
            current = next;
        }

        applied.push(clue);
        return entry;
    });

    return {
        newestFirst: [...chronological].reverse(),
        chronological,
        remainingFraction: remainingAfter(playableArea, current),
        conflictClueId,
        conflictingClueIds: conflictClueId === null
            ? []
            : findConflictingClues(clues, playableArea),
    };
}
