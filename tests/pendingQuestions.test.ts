import assert from "node:assert/strict";
import test from "node:test";

import type { Polygon } from "geojson";

import type { Area, Clue, CluePoint } from "../src/utils/clues.ts";
import { areaContains, searchAreaForClues } from "../src/utils/clues.ts";
import type { ConfiguredQuestion } from "../src/utils/questionOutcome.ts";
import {
    addPendingQuestion,
    answerPendingQuestion,
    isPendingQuestion,
    pendingAnswerLabels,
    removePendingQuestion,
    restorePendingQuestion,
    upgradePendingQuestion,
    type PendingQuestion,
} from "../src/utils/pendingQuestions.ts";
import {
    CURRENT_THERMOMETER_GEOMETRY_VERSION,
    LEGACY_THERMOMETER_GEOMETRY_VERSION,
} from "../src/utils/thermometerMetadata.ts";
import {
    thermometerQuestion,
    thermometerSides,
} from "../src/utils/thermometerQuestion.ts";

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

const PLAYABLE: Area = rect(0, 0, 10, 10);
const EXISTING: Clue = {
    id: "existing",
    kind: "matching",
    label: "Existing",
    answer: "keep",
    enabled: true,
    area: rect(0, 0, 5, 10),
};

function radar(label: string): ConfiguredQuestion {
    return { kind: "radar", center: { longitude: 2, latitude: 5 }, radiusMiles: 1, label };
}

test("setting questions aside keeps their ask order and records no clue", () => {
    let pending: PendingQuestion[] = [];
    pending = addPendingQuestion(pending, radar("First"), {
        id: "p1",
        askedAt: "2026-01-01T10:00:00.000Z",
    });
    pending = addPendingQuestion(pending, radar("Second"), {
        id: "p2",
        askedAt: "2026-01-01T10:05:00.000Z",
    });

    assert.deepEqual(pending.map(({ id }) => id), ["p1", "p2"]);
    assert.deepEqual(pending.map(({ question }) => question.label), ["First", "Second"]);
    assert.equal(searchAreaForClues([], PLAYABLE).area !== null, true);
});

test("a pending question freezes the configuration it was given", () => {
    const question = radar("Frozen");
    const [pending] = addPendingQuestion([], question, {
        id: "p1",
        askedAt: "2026-01-01T10:00:00.000Z",
    });
    assert.equal(pending.question.kind, "radar");
    if (pending.question.kind !== "radar") return;

    question.kind === "radar" && (question.center.longitude = 9);
    question.kind === "radar" && (question.radiusMiles = 99);

    assert.equal(pending.question.center.longitude, 2);
    assert.equal(pending.question.radiusMiles, 1);
});

test("a pending area question freezes its region and metadata", () => {
    const area = rect(0, 0, 2, 2);
    const matching: ConfiguredQuestion = {
        kind: "matching",
        area,
        label: "Hospitals",
        sourceKey: "landmark:6:-122.4:37.7",
        location: {
            point: { longitude: -122.4, latitude: 37.7 },
            label: "Search point",
        },
        matching: {
            category: 6,
            sourceKey: "landmark:6:-122.4:37.7",
            label: "Hospitals",
            anchor: { longitude: -122.4, latitude: 37.7 },
        },
    };
    const [pending] = addPendingQuestion([], matching, {
        id: "p1",
        askedAt: "2026-01-01T10:00:00.000Z",
    });
    if (pending.question.kind !== "matching") {
        assert.fail("expected a frozen matching question");
    }

    area.coordinates[0][0][0] = 9;
    matching.kind === "matching" && matching.matching &&
        (matching.matching.label = "Changed");

    assert.deepEqual(pending.question.area, rect(0, 0, 2, 2));
    assert.equal(pending.question.matching?.label, "Hospitals");
    assert.deepEqual(pending.question.location?.point, {
        longitude: -122.4,
        latitude: 37.7,
    });
});

test("answering one pending question applies it to the current clues and leaves the others", () => {
    let pending: PendingQuestion[] = [
        {
            id: "first",
            question: radar("First"),
            askedAt: "2026-01-01T10:00:00.000Z",
        },
        {
            id: "second",
            question: radar("Second"),
            askedAt: "2026-01-01T10:05:00.000Z",
        },
    ];

    const answer = answerPendingQuestion(
        pending,
        "second",
        [EXISTING],
        PLAYABLE,
        "exclude",
        { id: "answer-second", answeredAt: "2026-01-01T11:00:00.000Z" }
    );
    assert.ok(answer);
    pending = answer.pending;

    assert.deepEqual(pending.map(({ id }) => id), ["first"]);
    assert.deepEqual(answer.clues.map(({ id }) => id), ["existing", "answer-second"]);
    assert.equal(answer.clues[1].answer, "exclude");
    assert.equal(answer.record.remainingFraction !== null, true);

    const second = answerPendingQuestion(
        pending,
        "first",
        answer.clues,
        PLAYABLE,
        "keep",
        { id: "answer-first", answeredAt: "2026-01-01T11:05:00.000Z" }
    );
    assert.ok(second);
    assert.deepEqual(second.pending, []);
    assert.deepEqual(
        second.clues.map(({ id }) => id),
        ["existing", "answer-second", "answer-first"]
    );
});

test("undo can restore a pending question in its original ask position", () => {
    const original: PendingQuestion[] = [
        { id: "p1", question: radar("One"), askedAt: "2026-01-01T10:00:00.000Z" },
        { id: "p2", question: radar("Two"), askedAt: "2026-01-01T10:05:00.000Z" },
        { id: "p3", question: radar("Three"), askedAt: "2026-01-01T10:10:00.000Z" },
    ];

    const removed = removePendingQuestion(original, "p2");
    assert.deepEqual(removed.map(({ id }) => id), ["p1", "p3"]);

    const restored = restorePendingQuestion(removed, original[1]);
    assert.deepEqual(restored, original);
    // Restoring the same pending question twice cannot duplicate it.
    assert.deepEqual(restorePendingQuestion(restored, original[1]), original);
});

test("answering a missing pending question is explicit, not silent", () => {
    assert.equal(
        answerPendingQuestion([], "gone", [], PLAYABLE, "keep"),
        null
    );
});

test("pending answer labels follow the question type", () => {
    assert.deepEqual(pendingAnswerLabels(radar("Radar")), {
        keep: "Yes, inside",
        exclude: "No, outside",
    });
    assert.deepEqual(
        pendingAnswerLabels({ kind: "matching", area: rect(0, 0, 1, 1) }),
        { keep: "Yes, same", exclude: "No, different" }
    );
    assert.deepEqual(
        pendingAnswerLabels({ kind: "thermometer", area: rect(0, 0, 1, 1) }),
        { keep: "Hotter", exclude: "Colder" }
    );
});

test("saved pending questions are validated before use", () => {
    assert.equal(
        isPendingQuestion({
            id: "p1",
            question: radar("Valid"),
            askedAt: "2026-01-01T10:00:00.000Z",
        }),
        true
    );
    assert.equal(
        isPendingQuestion({
            id: "p1",
            question: { kind: "radar", center: { longitude: 2 }, radiusMiles: 1 },
            askedAt: "2026-01-01T10:00:00.000Z",
        }),
        false
    );
    assert.equal(
        isPendingQuestion({
            id: "p1",
            question: { kind: "matching", area: null },
            askedAt: "2026-01-01T10:00:00.000Z",
        }),
        false
    );
    assert.equal(isPendingQuestion({ id: "p1", question: radar("No time") }), false);
});

test("a saved matching question keeps the metadata needed to reopen it", () => {
    const question = {
        kind: "matching" as const,
        area: rect(0, 0, 1, 1),
        label: "District 9",
        sourceKey: "district-9",
        location: {
            point: { longitude: 0.5, latitude: 0.5 },
            label: "Search point",
        },
        matching: {
            category: 5,
            sourceKey: "district-9",
            label: "District 9",
            anchor: { longitude: 0.5, latitude: 0.5 },
        },
    };
    const pending = {
        id: "p1",
        question,
        askedAt: "2026-01-01T10:00:00.000Z",
    };

    assert.equal(isPendingQuestion(pending), true);
    assert.equal(
        isPendingQuestion({
            ...pending,
            question: { ...question, matching: { category: "district" } },
        }),
        false
    );
});

const THERMOMETER_START: CluePoint = { longitude: -122.49, latitude: 37.72 };
const THERMOMETER_FINISH: CluePoint = { longitude: -122.37, latitude: 37.81 };
const BETWEEN_DIVIDERS: CluePoint = {
    longitude: -122.4720380931098,
    latitude: 37.8,
};

function legacyThermometerPending(): PendingQuestion {
    const sides = thermometerSides(
        THERMOMETER_START,
        THERMOMETER_FINISH,
        LEGACY_THERMOMETER_GEOMETRY_VERSION
    );
    assert.ok(sides);
    return {
        id: "legacy-thermo",
        askedAt: "2026-01-01T10:00:00.000Z",
        question: {
            kind: "thermometer",
            area: sides.finish,
            label: "Thermometer · 1 mi",
            location: { point: { ...THERMOMETER_FINISH }, label: "Finish" },
            thermometer: {
                start: { ...THERMOMETER_START },
                finish: { ...THERMOMETER_FINISH },
                target: 1,
            },
        },
    };
}

test("a legacy awaiting Thermometer question is recorded with the geographic rule", () => {
    const pending = legacyThermometerPending();
    const upgraded = upgradePendingQuestion(pending);
    assert.notEqual(upgraded.question, pending.question);

    const answer = answerPendingQuestion(
        [pending],
        pending.id,
        [],
        PLAYABLE,
        "keep",
        { id: "legacy-answer", answeredAt: "2026-01-01T11:00:00.000Z" }
    );
    assert.ok(answer);
    const clue = answer.clues[0];
    assert.equal(clue.kind, "thermometer");
    if (clue.kind !== "thermometer") return;
    const expected = thermometerQuestion(THERMOMETER_START, THERMOMETER_FINISH, 1);
    assert.ok(expected?.kind === "thermometer");
    assert.deepEqual(clue.area, expected.area);
    assert.equal(
        clue.thermometer?.geometryVersion,
        CURRENT_THERMOMETER_GEOMETRY_VERSION
    );
    assert.equal(areaContains(clue.area, BETWEEN_DIVIDERS), true);
});
