import assert from "node:assert/strict";
import test from "node:test";

import type { Polygon } from "geojson";

import {
    buildClueHistory,
    type ClueHistoryEntry,
} from "../src/utils/clueHistory.ts";
import type { Area, Clue } from "../src/utils/clues.ts";

// A 10 x 10 degree square keeps the arithmetic exact and independent of the
// real city shape: every tenth of its width is a tenth of the city.
const PLAYABLE: Area = rect(0, 0, 10, 10);

function rect(west: number, south: number, east: number, north: number): Polygon {
    return {
        type: "Polygon",
        coordinates: [
            [
                [west, south],
                [east, south],
                [east, north],
                [west, north],
                [west, south],
            ],
        ],
    };
}

function clue(
    id: string,
    area: Area,
    answer: Clue["answer"],
    answeredAt: string | undefined,
    enabled = true
): Clue {
    return {
        id,
        kind: "matching",
        label: id,
        area,
        answer,
        enabled,
        answeredAt,
    };
}

function closeTo(actual: number | null, expected: number, message: string): void {
    assert.notEqual(actual, null, message);
    assert.ok(
        Math.abs((actual as number) - expected) < 1e-9,
        `${message}: expected ${actual} to be ${expected}`
    );
}

function entry(entries: ClueHistoryEntry[], id: string): ClueHistoryEntry {
    const found = entries.find((candidate) => candidate.clue.id === id);
    assert.ok(found, `missing history entry ${id}`);
    return found;
}

test("impacts are measured against the immediately preceding possible area", () => {
    const clues = [
        clue("wide", rect(0, 0, 8, 10), "keep", "2026-01-01T00:00:00.000Z"),
        clue("left", rect(0, 0, 2, 10), "exclude", "2026-01-02T00:00:00.000Z"),
        clue("small", rect(2, 0, 3, 10), "keep", "2026-01-03T00:00:00.000Z"),
    ];

    const history = buildClueHistory(clues, PLAYABLE);

    assert.deepEqual(
        history.chronological.map(({ clue: item }) => item.id),
        ["wide", "left", "small"]
    );
    closeTo(entry(history.chronological, "wide").eliminatedFraction, 0.2, "wide removed");
    closeTo(entry(history.chronological, "wide").remainingFraction, 0.8, "wide overall");
    // The second clue removes 2 of the 8 tenths that were still possible.
    closeTo(entry(history.chronological, "left").eliminatedFraction, 0.25, "left removed");
    closeTo(entry(history.chronological, "left").remainingFraction, 0.6, "left overall");
    // The third keeps 1 of the 6 tenths that were still possible.
    closeTo(
        entry(history.chronological, "small").eliminatedFraction,
        1 - 1 / 6,
        "small removed"
    );
    closeTo(entry(history.chronological, "small").remainingFraction, 0.1, "small overall");
    closeTo(history.remainingFraction, 0.1, "final overall");
    assert.equal(history.conflictClueId, null);
});

test("history is listed newest answer first while impacts stay chronological", () => {
    const clues = [
        clue("middle", rect(0, 0, 6, 10), "keep", "2026-01-02T00:00:00.000Z"),
        clue("oldest", rect(0, 0, 8, 10), "keep", "2026-01-01T00:00:00.000Z"),
        clue("newest", rect(0, 0, 4, 10), "keep", "2026-01-03T00:00:00.000Z"),
    ];

    const history = buildClueHistory(clues, PLAYABLE);

    assert.deepEqual(
        history.chronological.map(({ clue: item }) => item.id),
        ["oldest", "middle", "newest"]
    );
    assert.deepEqual(
        history.newestFirst.map(({ clue: item }) => item.id),
        ["newest", "middle", "oldest"]
    );
    // Oldest keeps 80%, middle keeps 6 of 8 (75% of what remained), newest
    // keeps 4 of 6 (one third of what remained).
    closeTo(entry(history.chronological, "oldest").eliminatedFraction, 0.2, "oldest removed");
    closeTo(entry(history.chronological, "middle").eliminatedFraction, 0.25, "middle removed");
    closeTo(entry(history.chronological, "newest").eliminatedFraction, 1 / 3, "newest removed");
    closeTo(history.remainingFraction, 0.4, "final overall");
});

test("disabled clues stay in history, keep their position and do not constrain", () => {
    const clues = [
        clue("wide", rect(0, 0, 8, 10), "keep", "2026-01-01T00:00:00.000Z"),
        clue("left", rect(0, 0, 2, 10), "exclude", "2026-01-02T00:00:00.000Z", false),
        clue("small", rect(0, 0, 1, 10), "keep", "2026-01-03T00:00:00.000Z"),
    ];

    const history = buildClueHistory(clues, PLAYABLE);

    assert.deepEqual(
        history.chronological.map(({ clue: item }) => item.id),
        ["wide", "left", "small"]
    );
    assert.equal(entry(history.chronological, "left").eliminatedFraction, null);
    closeTo(entry(history.chronological, "left").remainingFraction, 0.8, "left has no effect");
    // With `left` disabled the third clue keeps 1 of the 8 remaining tenths.
    closeTo(
        entry(history.chronological, "small").eliminatedFraction,
        1 - 1 / 8,
        "small removed after disabling"
    );
    closeTo(entry(history.chronological, "small").remainingFraction, 0.1, "small overall");
    closeTo(history.remainingFraction, 0.1, "final overall");
});

test("reversing an answer recalculates that clue and every later impact", () => {
    const before = buildClueHistory(
        [
            clue("wide", rect(0, 0, 8, 10), "keep", "2026-01-01T00:00:00.000Z"),
            clue("strip", rect(0, 0, 2, 10), "exclude", "2026-01-02T00:00:00.000Z"),
            clue("small", rect(0, 0, 1, 10), "keep", "2026-01-03T00:00:00.000Z"),
        ],
        PLAYABLE
    );
    const after = buildClueHistory(
        [
            clue("wide", rect(0, 0, 8, 10), "keep", "2026-01-01T00:00:00.000Z"),
            clue("strip", rect(0, 0, 2, 10), "keep", "2026-01-02T00:00:00.000Z"),
            clue("small", rect(0, 0, 1, 10), "keep", "2026-01-03T00:00:00.000Z"),
        ],
        PLAYABLE
    );

    closeTo(entry(before.chronological, "strip").eliminatedFraction, 0.25, "before strip");
    closeTo(entry(before.chronological, "small").eliminatedFraction, 1, "before small");
    closeTo(before.remainingFraction, 0, "before final overall");
    closeTo(entry(after.chronological, "strip").eliminatedFraction, 0.75, "after strip");
    closeTo(entry(after.chronological, "small").eliminatedFraction, 0.5, "after small");
    closeTo(after.remainingFraction, 0.1, "reversed final overall");
});

test("the first clue to empty the area keeps the conflict and later clues do not", () => {
    const clues = [
        clue("wide", rect(0, 0, 8, 10), "keep", "2026-01-01T00:00:00.000Z"),
        clue("everything", rect(0, 0, 10, 10), "exclude", "2026-01-02T00:00:00.000Z"),
        clue("after", rect(0, 0, 1, 10), "keep", "2026-01-03T00:00:00.000Z"),
    ];

    const history = buildClueHistory(clues, PLAYABLE);
    const emptied = entry(history.chronological, "everything");
    const after = entry(history.chronological, "after");

    closeTo(emptied.eliminatedFraction, 1, "emptying removes what was left");
    closeTo(emptied.remainingFraction, 0, "emptying leaves nothing");
    assert.equal(emptied.conflictCause, true);
    assert.equal(after.eliminatedFraction, null);
    closeTo(after.remainingFraction, 0, "after stays empty");
    assert.equal(after.conflictCause, false);
    assert.equal(history.conflictClueId, "everything");
    closeTo(history.remainingFraction, 0, "overall zero");
    // Removing the clue that emptied the area restores it; the later answer
    // covers everything and is therefore not part of the contradiction.
    assert.deepEqual(history.conflictingClueIds, ["everything"]);
});

test("conflicting clues are those whose removal restores a possible area", () => {
    // A and B overlap, and C keeps two strips that miss their overlap. No
    // single clue is the cause on its own: dropping any one restores an area.
    const clashes: Area = {
        type: "MultiPolygon",
        coordinates: [
            rect(1, 0, 2, 10).coordinates,
            rect(7, 0, 8, 10).coordinates,
        ],
    };
    const clues = [
        clue("a", rect(0, 0, 6, 10), "keep", "2026-01-01T00:00:00.000Z"),
        clue("b", rect(4, 0, 10, 10), "keep", "2026-01-02T00:00:00.000Z"),
        clue("c", clashes, "keep", "2026-01-03T00:00:00.000Z"),
        clue("later", rect(0, 0, 10, 10), "keep", "2026-01-04T00:00:00.000Z"),
    ];

    const history = buildClueHistory(clues, PLAYABLE);

    assert.equal(history.conflictClueId, "c");
    assert.deepEqual(history.conflictingClueIds, ["a", "b", "c"]);
    closeTo(history.remainingFraction, 0, "triple conflict leaves nothing");
});

test("individually disjoint keeps report only the first cause", () => {
    const clues = [
        clue("first", rect(0, 0, 4, 10), "keep", "2026-01-01T00:00:00.000Z"),
        clue("second", rect(6, 0, 10, 10), "keep", "2026-01-02T00:00:00.000Z"),
        clue("third", rect(4, 0, 5, 10), "keep", "2026-01-03T00:00:00.000Z"),
    ];

    const history = buildClueHistory(clues, PLAYABLE);

    assert.equal(history.conflictClueId, "second");
    // Dropping either later keep still leaves the first and second disjoint.
    assert.deepEqual(history.conflictingClueIds, []);
});

test("a disabled clue never reports as conflicting", () => {
    const clues = [
        clue("wide", rect(0, 0, 8, 10), "keep", "2026-01-01T00:00:00.000Z"),
        clue("everything", rect(0, 0, 10, 10), "exclude", "2026-01-02T00:00:00.000Z"),
        clue("off", rect(0, 0, 10, 10), "exclude", "2026-01-03T00:00:00.000Z", false),
    ];

    const history = buildClueHistory(clues, PLAYABLE);

    assert.equal(history.conflictClueId, "everything");
    assert.deepEqual(history.conflictingClueIds, ["everything"]);
});
