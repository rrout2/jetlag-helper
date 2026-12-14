import assert from "node:assert/strict";
import test from "node:test";

import { areaContains, searchAreaForClues, type CluePoint } from "../src/utils/clues.ts";
import { BOTTOM_RIGHT, TOP_LEFT } from "../src/consts/coordinates.ts";
import {
    previewQuestionOutcomes,
    recordQuestionAnswer,
} from "../src/utils/questionOutcome.ts";
import {
    isThermometerDraft,
    parseThermometerTarget,
    sameThermometerDraft,
    thermometerDistanceMiles,
    thermometerQuestion,
    thermometerSides,
} from "../src/utils/thermometerQuestion.ts";
import { TEST_PLAYABLE_AREA, squareMiles } from "./playableFixture.ts";

const START: CluePoint = { longitude: -122.45, latitude: 37.77 };
const FINISH: CluePoint = { longitude: -122.41, latitude: 37.77 };
const CLOSER_TO_START: CluePoint = { longitude: -122.49, latitude: 37.77 };
const CLOSER_TO_FINISH: CluePoint = { longitude: -122.37, latitude: 37.77 };
const START_AND_FINISH_DISTANCE_MILES = 2.18;

function closeTo(actual: number | null, expected: number, tolerance = 1e-9): void {
    assert.notEqual(actual, null);
    assert.ok(
        Math.abs((actual as number) - expected) <= tolerance,
        `expected ${actual} to be ${expected}`
    );
}

test("thermometer targets accept presets and positive custom miles", () => {
    assert.equal(parseThermometerTarget("0.5"), 0.5);
    assert.equal(parseThermometerTarget("1"), 1);
    assert.equal(parseThermometerTarget("2"), 2);
    assert.equal(parseThermometerTarget("1.25"), 1.25);
    assert.equal(parseThermometerTarget("0"), null);
    assert.equal(parseThermometerTarget("-1"), null);
    assert.equal(parseThermometerTarget(""), null);
    assert.equal(parseThermometerTarget("miles"), null);
});

test("coincident endpoints are rejected", () => {
    assert.equal(thermometerSides(START, { ...START }), null);
    assert.equal(thermometerQuestion(START, { ...START }), null);
    assert.equal(
        thermometerSides(
            { longitude: -122.45, latitude: 37.77 },
            { longitude: -122.45 + 1e-12, latitude: 37.77 }
        ),
        null
    );
});

test("hotter keeps the finish side and colder keeps the start side", () => {
    const sides = thermometerSides(START, FINISH);
    assert.ok(sides);

    assert.equal(areaContains(sides.finish, CLOSER_TO_FINISH), true);
    assert.equal(areaContains(sides.finish, CLOSER_TO_START), false);
    assert.equal(areaContains(sides.start, CLOSER_TO_START), true);
    assert.equal(areaContains(sides.start, CLOSER_TO_FINISH), false);

    // Reversed endpoints swap the two sides: Hotter always follows the finish.
    const reversed = thermometerSides(FINISH, START);
    assert.ok(reversed);
    assert.equal(areaContains(reversed.finish, CLOSER_TO_START), true);
    assert.equal(areaContains(reversed.finish, CLOSER_TO_FINISH), false);
});

test("the dividing line separates the two endpoint sides", () => {
    const sides = thermometerSides(START, FINISH);
    assert.ok(sides);
    const [a, b] = sides.divider;
    const midpoint = (START.longitude + FINISH.longitude) / 2;
    // The line crosses the map bounds on both sides of the question.
    assert.ok(a.latitude !== b.latitude || a.longitude !== b.longitude);
    assert.ok(Math.min(a.longitude, b.longitude) <= midpoint);
    assert.ok(Math.max(a.longitude, b.longitude) >= midpoint);
});

test("preview and recorded answers agree for Hotter and Colder", () => {
    const question = thermometerQuestion(START, FINISH, 1);
    assert.ok(question);

    const midpointLongitude = (START.longitude + FINISH.longitude) / 2;
    const finishShare = (BOTTOM_RIGHT.longitude - midpointLongitude) /
        (BOTTOM_RIGHT.longitude - TOP_LEFT.longitude);
    const startShare = 1 - finishShare;

    const preview = previewQuestionOutcomes(question, [], TEST_PLAYABLE_AREA);
    closeTo(preview.keep.fractionOfCurrent, finishShare, 0.01);
    closeTo(preview.exclude.fractionOfCurrent, startShare, 0.01);
    closeTo(
        (preview.keep.fractionOfCurrent ?? 0) +
            (preview.exclude.fractionOfCurrent ?? 0),
        1
    );

    for (const answer of ["keep", "exclude"] as const) {
        const { clues, record } = recordQuestionAnswer(
            question,
            [],
            TEST_PLAYABLE_AREA,
            answer,
            { id: `thermo-${answer}`, answeredAt: "2026-01-01T00:00:00.000Z" }
        );
        const result = searchAreaForClues(clues, TEST_PLAYABLE_AREA).area;
        assert.deepEqual(result, preview[answer].area, `${answer} agrees with its preview`);
        closeTo(record.eliminatedFraction, 1 - preview[answer].fractionOfCurrent!, 0.01);
        closeTo(record.remainingFraction, preview[answer].fractionOfCity, 0.01);
        assert.equal(record.conflict, false);

        if (answer === "keep") {
            assert.ok(result);
            assert.equal(areaContains(result, CLOSER_TO_FINISH), true);
            assert.equal(areaContains(result, CLOSER_TO_START), false);
        } else {
            assert.ok(result);
            assert.equal(areaContains(result, CLOSER_TO_START), true);
            assert.equal(areaContains(result, CLOSER_TO_FINISH), false);
        }
    }
});

test("the measured distance is straight-line miles between the endpoints", () => {
    closeTo(
        thermometerDistanceMiles(START, FINISH),
        START_AND_FINISH_DISTANCE_MILES,
        0.02
    );
    closeTo(thermometerDistanceMiles(START, { ...START }), 0);
});

test("thermometer drafts round-trip and compare", () => {
    const draft = {
        kind: "thermometer" as const,
        start: START,
        finish: FINISH,
        target: "1",
    };
    assert.equal(isThermometerDraft(draft), true);
    assert.equal(isThermometerDraft({ ...draft, start: null }), true);
    assert.equal(isThermometerDraft({ ...draft, target: 1 }), false);
    assert.equal(isThermometerDraft({ ...draft, kind: "radar" }), false);
    assert.equal(isThermometerDraft({ ...draft, finish: { longitude: "x" } }), false);

    assert.equal(sameThermometerDraft(draft, { ...draft, start: { ...START } }), true);
    assert.equal(
        sameThermometerDraft(draft, { ...draft, finish: { ...FINISH, latitude: 37.78 } }),
        false
    );
    assert.ok(squareMiles(TEST_PLAYABLE_AREA) > 0);
});
