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
    thermometerAnswerForPoint,
    thermometerDistancesMiles,
    thermometerDistanceMiles,
    thermometerDivider,
    thermometerPointSide,
    thermometerQuestion,
    thermometerSides,
    thermometerSuggestion,
} from "../src/utils/thermometerQuestion.ts";
import {
    CURRENT_THERMOMETER_GEOMETRY_VERSION,
    LEGACY_THERMOMETER_GEOMETRY_VERSION,
    isThermometerMetadata,
} from "../src/utils/thermometerMetadata.ts";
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
    const divider = sides.divider;
    assert.ok(divider.length >= 2);
    const a = divider[0];
    const b = divider[divider.length - 1];
    const midpoint = (START.longitude + FINISH.longitude) / 2;
    // The line crosses the map bounds on both sides of the question.
    assert.ok(a.latitude !== b.latitude || a.longitude !== b.longitude);
    assert.ok(Math.min(a.longitude, b.longitude) <= midpoint);
    assert.ok(Math.max(a.longitude, b.longitude) >= midpoint);
});

test("the exported divider helper returns the same geographic boundary", () => {
    const sides = thermometerSides(START, FINISH);
    assert.ok(sides);
    assert.deepEqual(thermometerDivider(START, FINISH), sides.divider);
    assert.equal(thermometerDivider(START, { ...START }), null);

    // New clues record the geographic rule; legacy metadata may omit its version.
    const question = thermometerQuestion(START, FINISH, 1);
    assert.ok(question?.kind === "thermometer");
    assert.equal(
        question.thermometer?.geometryVersion,
        CURRENT_THERMOMETER_GEOMETRY_VERSION
    );
    assert.equal(
        isThermometerMetadata({
            start: START,
            finish: FINISH,
            target: 1,
        }),
        true
    );
    assert.equal(
        isThermometerMetadata({
            start: START,
            finish: FINISH,
            target: 1,
            geometryVersion: LEGACY_THERMOMETER_GEOMETRY_VERSION,
        }),
        true
    );
    assert.equal(
        isThermometerMetadata({
            start: START,
            finish: FINISH,
            target: 1,
            geometryVersion: 3,
        }),
        false
    );
});

const DIAGONAL_START: CluePoint = { longitude: -122.49, latitude: 37.72 };
const DIAGONAL_FINISH: CluePoint = { longitude: -122.37, latitude: 37.81 };
// Halfway between the old projected divider and the geographic divider at 37.8 N.
const PROJECTED_DISAGREEMENT: CluePoint = {
    longitude: -122.4720380931098,
    latitude: 37.8,
};
const NEAR_TIE: CluePoint = {
    longitude: -122.43601845469107,
    latitude: 37.77,
};
const EXACT_EQUALITY: CluePoint = {
    longitude: (START.longitude + FINISH.longitude) / 2,
    latitude: START.latitude,
};

test("geographic suggestion agrees with previews and recorded deductions", () => {
    assert.equal(thermometerPointSide(START, FINISH, CLOSER_TO_FINISH), "finish");
    assert.equal(thermometerPointSide(START, FINISH, CLOSER_TO_START), "start");
    assert.equal(thermometerSuggestion(START, FINISH, CLOSER_TO_FINISH), "hotter");
    assert.equal(thermometerSuggestion(START, FINISH, CLOSER_TO_START), "colder");
    assert.equal(thermometerAnswerForPoint(START, FINISH, CLOSER_TO_FINISH), "keep");
    assert.equal(thermometerAnswerForPoint(START, FINISH, CLOSER_TO_START), "exclude");

    const distances = thermometerDistancesMiles(START, FINISH, CLOSER_TO_FINISH);
    assert.ok(distances);
    closeTo(distances.start, thermometerDistanceMiles(START, CLOSER_TO_FINISH));
    closeTo(distances.finish, thermometerDistanceMiles(FINISH, CLOSER_TO_FINISH));
    assert.equal(thermometerDistancesMiles(START, FINISH, { longitude: 999, latitude: 0 }), null);
});

test("the geographic divider disagrees with the old projected rule on the right side", () => {
    const legacy = thermometerSides(
        DIAGONAL_START,
        DIAGONAL_FINISH,
        LEGACY_THERMOMETER_GEOMETRY_VERSION
    );
    const geographic = thermometerSides(DIAGONAL_START, DIAGONAL_FINISH);
    assert.ok(legacy);
    assert.ok(geographic);

    // The old Mercator bisector puts this point closer to the start; the
    // unrounded geographic distance puts it closer to the finish.
    assert.equal(areaContains(legacy.start, PROJECTED_DISAGREEMENT), true);
    assert.equal(areaContains(legacy.finish, PROJECTED_DISAGREEMENT), false);
    assert.equal(areaContains(geographic.start, PROJECTED_DISAGREEMENT), false);
    assert.equal(areaContains(geographic.finish, PROJECTED_DISAGREEMENT), true);
    assert.equal(thermometerSuggestion(
        DIAGONAL_START,
        DIAGONAL_FINISH,
        PROJECTED_DISAGREEMENT
    ), "hotter");
    assert.equal(thermometerAnswerForPoint(
        DIAGONAL_START,
        DIAGONAL_FINISH,
        PROJECTED_DISAGREEMENT
    ), "keep");

    const question = thermometerQuestion(DIAGONAL_START, DIAGONAL_FINISH, 1);
    assert.ok(question);
    const preview = previewQuestionOutcomes(question, [], TEST_PLAYABLE_AREA);
    assert.equal(areaContains(preview.keep.area, PROJECTED_DISAGREEMENT), true);
    assert.equal(areaContains(preview.exclude.area, PROJECTED_DISAGREEMENT), false);

    for (const answer of ["keep", "exclude"] as const) {
        const { clues } = recordQuestionAnswer(
            question,
            [],
            TEST_PLAYABLE_AREA,
            answer,
            { id: `geo-${answer}`, answeredAt: "2026-01-01T00:00:00.000Z" }
        );
        const result = searchAreaForClues(clues, TEST_PLAYABLE_AREA).area;
        assert.ok(result);
        assert.equal(
            areaContains(result, PROJECTED_DISAGREEMENT),
            answer === "keep",
            `${answer} recorded deduction follows the geographic rule`
        );
    }
});

test("a near tie compares raw geographic distances instead of rounding to a tie", () => {
    const distances = thermometerDistancesMiles(
        DIAGONAL_START,
        DIAGONAL_FINISH,
        NEAR_TIE
    );
    assert.ok(distances);
    assert.equal(distances.start.toFixed(3), distances.finish.toFixed(3));
    assert.ok(Math.abs(distances.finish - distances.start) > 1e-9);
    assert.equal(
        thermometerSuggestion(DIAGONAL_START, DIAGONAL_FINISH, NEAR_TIE),
        distances.finish < distances.start ? "hotter" : "colder"
    );
    assert.equal(
        thermometerAnswerForPoint(DIAGONAL_START, DIAGONAL_FINISH, NEAR_TIE),
        "keep"
    );

    const question = thermometerQuestion(DIAGONAL_START, DIAGONAL_FINISH, 1);
    assert.ok(question);
    const preview = previewQuestionOutcomes(question, [], TEST_PLAYABLE_AREA);
    assert.equal(areaContains(preview.keep.area, NEAR_TIE), true);
    assert.equal(areaContains(preview.exclude.area, NEAR_TIE), false);
});

test("exact equality has no suggestion and the divider counts under either answer", () => {
    const distances = thermometerDistancesMiles(START, FINISH, EXACT_EQUALITY);
    assert.ok(distances);
    closeTo(distances.start, distances.finish, 1e-12);
    assert.equal(thermometerPointSide(START, FINISH, EXACT_EQUALITY), null);
    assert.equal(thermometerSuggestion(START, FINISH, EXACT_EQUALITY), null);
    assert.equal(thermometerAnswerForPoint(START, FINISH, EXACT_EQUALITY), null);

    const sides = thermometerSides(START, FINISH);
    assert.ok(sides);
    assert.equal(areaContains(sides.start, EXACT_EQUALITY), true);
    assert.equal(areaContains(sides.finish, EXACT_EQUALITY), true);

    const question = thermometerQuestion(START, FINISH, 1);
    assert.ok(question);
    const preview = previewQuestionOutcomes(question, [], TEST_PLAYABLE_AREA);
    assert.equal(areaContains(preview.keep.area, EXACT_EQUALITY), true);
    assert.equal(areaContains(preview.exclude.area, EXACT_EQUALITY), true);

    for (const answer of ["keep", "exclude"] as const) {
        const { clues } = recordQuestionAnswer(
            question,
            [],
            TEST_PLAYABLE_AREA,
            answer,
            { id: `equal-${answer}`, answeredAt: "2026-01-01T00:00:00.000Z" }
        );
        const result = searchAreaForClues(clues, TEST_PLAYABLE_AREA).area;
        assert.ok(result);
        assert.equal(
            areaContains(result, EXACT_EQUALITY),
            true,
            `${answer} keeps the equal-distance divider`
        );
    }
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

test("bisector touching the north boundary twice preserves both sides and their partition", () => {
    const start: CluePoint = {
        longitude: -122.50648049999998,
        latitude: 37.834997,
    };
    const finish: CluePoint = {
        longitude: -122.50648049294978,
        latitude: 37.834989569866586,
    };
    const sides = thermometerSides(start, finish);
    assert.ok(sides);
    // The great circle dips outside the north edge between two crossings, so
    // the start side is two separate pockets rather than a single polygon.
    assert.equal(sides.start.type, "MultiPolygon");
    assert.equal(sides.start.coordinates.length, 2);
    assert.equal(sides.finish.type, "Polygon");

    const bounds = squareMiles(TEST_PLAYABLE_AREA);
    const partition = squareMiles(sides.start) + squareMiles(sides.finish);
    assert.ok(
        Math.abs(partition - bounds) / bounds <= 1e-6,
        `sides did not partition the map bounds: ${partition} vs ${bounds}`
    );

    const probes: CluePoint[] = [
        start,
        finish,
        {
            longitude: TOP_LEFT.longitude + 0.005,
            latitude: TOP_LEFT.latitude - 1e-6,
        },
        {
            longitude: BOTTOM_RIGHT.longitude - 0.005,
            latitude: TOP_LEFT.latitude - 1e-6,
        },
        {
            longitude: (TOP_LEFT.longitude + BOTTOM_RIGHT.longitude) / 2,
            latitude: TOP_LEFT.latitude - 1e-6,
        },
        {
            longitude: (TOP_LEFT.longitude + BOTTOM_RIGHT.longitude) / 2,
            latitude: (TOP_LEFT.latitude + BOTTOM_RIGHT.latitude) / 2,
        },
    ];
    for (const probe of probes) {
        const side = thermometerPointSide(start, finish, probe);
        assert.notEqual(side, null, `no side for probe ${JSON.stringify(probe)}`);
        const inStart = areaContains(sides.start, probe);
        const inFinish = areaContains(sides.finish, probe);
        assert.equal(
            inStart,
            side === "start",
            `start area disagrees with point side for ${JSON.stringify(probe)}`
        );
        assert.equal(
            inFinish,
            side === "finish",
            `finish area disagrees with point side for ${JSON.stringify(probe)}`
        );
    }

    const reversed = thermometerSides(finish, start);
    assert.ok(reversed);
    assert.equal(reversed.start.type, "Polygon");
    assert.equal(reversed.finish.type, "MultiPolygon");
    for (const probe of probes) {
        assert.equal(
            areaContains(reversed.start, probe),
            areaContains(sides.finish, probe)
        );
        assert.equal(
            areaContains(reversed.finish, probe),
            areaContains(sides.start, probe)
        );
    }

    assert.equal(sides.dividerArcs.length, 2);
    assert.ok(sides.dividerArcs.every((arc) => arc.length >= 2));
    for (const point of sides.divider) {
        assert.ok(point.longitude >= TOP_LEFT.longitude);
        assert.ok(point.longitude <= BOTTOM_RIGHT.longitude);
        assert.ok(point.latitude >= BOTTOM_RIGHT.latitude);
        assert.ok(point.latitude <= TOP_LEFT.latitude);
    }
    assert.deepEqual(
        thermometerDivider(start, finish, CURRENT_THERMOMETER_GEOMETRY_VERSION),
        sides.divider
    );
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
