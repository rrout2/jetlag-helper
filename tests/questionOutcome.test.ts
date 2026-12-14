import assert from "node:assert/strict";
import test from "node:test";

import type { Polygon } from "geojson";

import {
    remainingFraction,
    searchAreaForClues,
    type Area,
    type Clue,
    type CluePoint,
} from "../src/utils/clues.ts";
import {
    previewQuestionOutcomes,
    recordQuestionAnswer,
    undoQuestionAnswer,
    type ConfiguredQuestion,
} from "../src/utils/questionOutcome.ts";
import { squareMiles } from "./playableFixture.ts";

// A 10 x 10 degree square keeps the arithmetic exact and independent of the
// real city shape: areas scale with the rectangle widths.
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

function areaQuestion(area: Area): ConfiguredQuestion {
    return { kind: "matching", area, label: "Test region" };
}

function keepClue(area: Area): Clue {
    return {
        id: "existing",
        kind: "matching",
        label: "Existing keep",
        answer: "keep",
        enabled: true,
        area,
    };
}

function closeTo(actual: number | null, expected: number): void {
    assert.notEqual(actual, null);
    assert.ok(
        Math.abs((actual as number) - expected) < 1e-9,
        `expected ${actual} to be ${expected}`
    );
}

test("preview matches the recorded answer for both outcomes", () => {
    const clues = [keepClue(rect(0, 0, 4, 10))];
    const question = areaQuestion(rect(0, 0, 1, 10));
    const preview = previewQuestionOutcomes(question, clues, PLAYABLE);

    closeTo(preview.keep.fractionOfCurrent, 0.25);
    closeTo(preview.keep.fractionOfCity, 0.1);
    closeTo(preview.exclude.fractionOfCurrent, 0.75);
    closeTo(preview.exclude.fractionOfCity, 0.3);

    for (const answer of ["keep", "exclude"] as const) {
        const { clues: recorded, record } = recordQuestionAnswer(
            question,
            clues,
            PLAYABLE,
            answer,
            { id: `answer-${answer}`, answeredAt: "2026-01-01T00:00:00.000Z" }
        );
        const result = searchAreaForClues(recorded, PLAYABLE).area;
        assert.ok(result);

        // The recorded result is exactly the previewed outcome.
        assert.deepEqual(
            result,
            preview[answer].area,
            `${answer} answer agrees with its preview`
        );
        closeTo(remainingFraction(PLAYABLE, result), preview[answer].fractionOfCity);
        closeTo(record.remainingFraction, preview[answer].fractionOfCity);
        const expectedEliminated = 1 - (preview[answer].fractionOfCurrent as number);
        closeTo(record.eliminatedFraction, expectedEliminated);
        assert.equal(record.conflict, false);
    }
});

test("a 40% to 10% city change reads as 25% preview, 75% eliminated, 10% overall", () => {
    const clues = [keepClue(rect(0, 0, 4, 10))];
    const question = areaQuestion(rect(0, 0, 1, 10));

    const preview = previewQuestionOutcomes(question, clues, PLAYABLE);
    closeTo(preview.current.fractionOfCity, 0.4);
    closeTo(preview.keep.fractionOfCurrent, 0.25);

    const { clues: recorded, record } = recordQuestionAnswer(
        question,
        clues,
        PLAYABLE,
        "keep",
        { id: "ten-percent", answeredAt: "2026-01-01T00:00:00.000Z" }
    );

    closeTo(record.remainingFraction, 0.1);
    closeTo(record.eliminatedFraction, 0.75);
    closeTo(
        remainingFraction(PLAYABLE, searchAreaForClues(recorded, PLAYABLE).area),
        0.1
    );
});

test("radar previews inside and outside agree with their recorded deductions", () => {
    const center: CluePoint = { longitude: 5, latitude: 5 };
    const question: ConfiguredQuestion = {
        kind: "radar",
        center,
        radiusMiles: 200,
    };
    const preview = previewQuestionOutcomes(question, [], PLAYABLE);

    assert.ok(preview.keep.area);
    assert.ok(preview.exclude.area);
    closeTo(
        preview.keep.fractionOfCurrent! + preview.exclude.fractionOfCurrent!,
        1
    );

    for (const answer of ["keep", "exclude"] as const) {
        const { clues, record } = recordQuestionAnswer(
            question,
            [],
            PLAYABLE,
            answer,
            { id: `radar-${answer}`, answeredAt: "2026-01-01T00:00:00.000Z" }
        );
        assert.equal(clues.length, 1);
        assert.equal(clues[0].kind, "radar");
        assert.equal(clues[0].answer, answer);
        assert.deepEqual(
            searchAreaForClues(clues, PLAYABLE).area,
            preview[answer].area
        );
        assert.equal(record.conflict, false);
    }
});

test("an answer that empties the area is a safe zero-area outcome", () => {
    // A keep region outside the playable area cannot contain the hider.
    const question = areaQuestion(rect(20, 20, 21, 21));
    const preview = previewQuestionOutcomes(question, [], PLAYABLE);

    assert.equal(preview.keep.area, null);
    assert.equal(preview.keep.conflict, true);
    closeTo(preview.keep.fractionOfCurrent, 0);
    closeTo(preview.keep.fractionOfCity, 0);

    const { record } = recordQuestionAnswer(
        question,
        [],
        PLAYABLE,
        "keep",
        { id: "empty", answeredAt: "2026-01-01T00:00:00.000Z" }
    );
    assert.equal(record.remainingFraction, 0);
    closeTo(record.eliminatedFraction, 1);
    assert.equal(record.conflict, true);
});

test("preview never divides by zero when no possible area remains", () => {
    const clues = [keepClue(rect(0, 0, 1, 1))];
    const emptied = [
        ...clues,
        { ...keepClue(rect(8, 8, 9, 9)), id: "disjoint" },
    ];
    assert.equal(searchAreaForClues(emptied, PLAYABLE).area, null);

    const preview = previewQuestionOutcomes(
        areaQuestion(rect(0, 0, 4, 1)),
        emptied,
        PLAYABLE
    );
    assert.equal(preview.current.area, null);
    assert.equal(preview.current.fractionOfCity, null);
    assert.equal(preview.keep.fractionOfCurrent, null);
    assert.equal(preview.exclude.fractionOfCurrent, null);
    assert.equal(preview.keep.fractionOfCity, null);
});

test("undo restores the prior deductions and keeps the question for pending flows", () => {
    const clues = [keepClue(rect(0, 0, 4, 10))];
    const before = structuredClone(clues);
    const { clues: recorded, record } = recordQuestionAnswer(
        areaQuestion(rect(0, 0, 1, 10)),
        clues,
        PLAYABLE,
        "keep",
        { id: "undo-me", answeredAt: "2026-01-01T00:00:00.000Z" }
    );
    assert.equal(recorded.length, 2);

    assert.deepEqual(undoQuestionAnswer(recorded, record), before);
    assert.deepEqual(record.question, areaQuestion(rect(0, 0, 1, 10)));
    assert.equal(record.clueId, "undo-me");
});

test("preview leaves the existing clues untouched", () => {
    const clues = [keepClue(rect(0, 0, 4, 10))];
    const before = JSON.stringify(clues);

    previewQuestionOutcomes(areaQuestion(rect(0, 0, 1, 10)), clues, PLAYABLE);
    assert.equal(JSON.stringify(clues), before);
});

test("a recorded matching clue keeps the metadata for later editing and pending flows", () => {
    const question: ConfiguredQuestion = {
        kind: "matching",
        area: rect(0, 0, 1, 10),
        label: "District 9",
        sourceKey: "district-9",
        location: {
            point: { longitude: 0.5, latitude: 5 },
            label: "Search point",
        },
        matching: {
            category: 5,
            sourceKey: "district-9",
            label: "District 9",
            anchor: { longitude: 0.5, latitude: 5 },
        },
    };
    const { clues, record } = recordQuestionAnswer(
        question,
        [],
        PLAYABLE,
        "exclude",
        { id: "district-clue", answeredAt: "2026-01-01T00:00:00.000Z" }
    );
    const clue = clues[0];

    assert.equal(clue.kind, "matching");
    if (clue.kind !== "matching") return;
    assert.deepEqual(clue.matching, question.kind === "matching" ? question.matching : null);
    assert.deepEqual(record.question, question);
});

test("the area question keeps the city square-miles scale", () => {
    // Guards the fixture contract: ratios above only work while both the
    // playable area and the region share the same coordinate space.
    assert.ok(squareMiles(PLAYABLE) > 0);
});
