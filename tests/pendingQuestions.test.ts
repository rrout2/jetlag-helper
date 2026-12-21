import assert from "node:assert/strict";
import test from "node:test";

import type { Polygon } from "geojson";

import type { Area, Clue, CluePoint } from "../src/utils/clues.ts";
import { areaContains, searchAreaForClues } from "../src/utils/clues.ts";
import type { ConfiguredQuestion } from "../src/utils/questionOutcome.ts";
import {
    addPendingQuestion,
    answerPendingQuestion,
    createPendingQuestion,
    finalizeConfiguredQuestion,
    isPendingQuestion,
    pendingAnswerLabels,
    pendingFinalizedQuestion,
    removePendingQuestion,
    replacePendingQuestion,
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

test("new pending questions freeze the shareable payload under their reference", () => {
    const radarQuestion = radar("Shared");
    const [pending] = addPendingQuestion([], radarQuestion, {
        id: "ref-radar",
        askedAt: "2026-01-01T10:00:00.000Z",
    });
    assert.deepEqual(pending.finalized, {
        reference: "ref-radar",
        question: {
            kind: "radar",
            center: { longitude: 2, latitude: 5 },
            radiusMiles: 1,
        },
    });
    assert.equal(isPendingQuestion(pending), true);

    const matching: ConfiguredQuestion = {
        kind: "matching",
        area: rect(0, 0, 2, 2),
        label: "General Hospital",
        sourceKey: "landmark:6:-122.4:37.7",
        matching: {
            category: 6,
            sourceKey: "landmark:6:-122.4:37.7",
            label: "General Hospital",
            anchor: { longitude: -122.4, latitude: 37.7 },
            revision: "hospitals-r1",
        },
    };
    const finalized = finalizeConfiguredQuestion(matching, "ref-matching");
    assert.deepEqual(finalized, {
        reference: "ref-matching",
        question: {
            kind: "matching",
            category: 6,
            selection: {
                type: "landmark",
                id: "landmark:6:-122.4:37.7",
                name: "General Hospital",
            },
            revision: "hospitals-r1",
        },
    });

    const thermometer: ConfiguredQuestion = {
        kind: "thermometer",
        area: rect(0, 0, 2, 2),
        thermometer: {
            start: { longitude: -122.41, latitude: 37.78 },
            finish: { longitude: -122.45, latitude: 37.76 },
            target: 2,
        },
    };
    assert.deepEqual(finalizeConfiguredQuestion(thermometer, "ref-thermo"), {
        reference: "ref-thermo",
        question: {
            kind: "thermometer",
            start: { longitude: -122.41, latitude: 37.78 },
            finish: { longitude: -122.45, latitude: 37.76 },
        },
    });
});

test("old pending questions fall back to a payload with an unknown matching revision", () => {
    const legacy: PendingQuestion = {
        id: "legacy-ref",
        askedAt: "2026-01-01T10:00:00.000Z",
        question: {
            kind: "matching",
            area: rect(0, 0, 2, 2),
            label: "District 9",
            sourceKey: "district-9",
            matching: {
                category: 5,
                sourceKey: "district-9",
                label: "District 9",
                anchor: { longitude: -122.4, latitude: 37.7 },
            },
        },
    };
    assert.deepEqual(pendingFinalizedQuestion(legacy), {
        reference: "legacy-ref",
        question: {
            kind: "matching",
            category: 5,
            selection: { type: "district", id: "district-9", name: "District 9" },
            revision: null,
        },
    });

    const corrupted = {
        ...legacy,
        finalized: {
            reference: "another-ref",
            question: { kind: "radar", center: { longitude: 0, latitude: 0 }, radiusMiles: 1 },
        },
    };
    assert.equal(isPendingQuestion(corrupted), false);
});

test("adding a pending question with an existing reference is a no-op", () => {
    const original = createPendingQuestion(radar("Original"), {
        id: "same-ref",
        askedAt: "2026-01-01T10:00:00.000Z",
    });
    const duplicate = addPendingQuestion([original], radar("Duplicate"), {
        id: "same-ref",
        askedAt: "2026-01-01T10:05:00.000Z",
    });
    assert.deepEqual(duplicate, [original]);

    const mismatched = {
        reference: "same-ref",
        question: {
            kind: "matching" as const,
            category: 5,
            selection: {
                type: "district" as const,
                id: "district-9",
                name: "District 9",
            },
            revision: null,
        },
    };
    const imported = addPendingQuestion([original], radar("Imported"), {
        id: "same-ref",
        askedAt: "2026-01-01T10:10:00.000Z",
        finalized: mismatched,
    });
    assert.deepEqual(imported, [original]);
});

test("a mismatched frozen payload is ignored in favor of the configured question", () => {
    const mismatched = {
        reference: "ref-import",
        question: {
            kind: "matching" as const,
            category: 5,
            selection: {
                type: "district" as const,
                id: "district-9",
                name: "District 9",
            },
            revision: null,
        },
    };
    const [pending] = addPendingQuestion([], radar("Radar"), {
        id: "ref-import",
        askedAt: "2026-01-01T10:00:00.000Z",
        finalized: mismatched,
    });
    assert.equal(isPendingQuestion(pending), true);
    assert.deepEqual(pending.finalized, {
        reference: "ref-import",
        question: {
            kind: "radar",
            center: { longitude: 2, latitude: 5 },
            radiusMiles: 1,
        },
    });
    assert.deepEqual(pendingFinalizedQuestion(pending), pending.finalized);

    const altered = {
        ...pending,
        finalized: {
            reference: "ref-import",
            question: {
                kind: "radar" as const,
                center: { longitude: 2, latitude: 5 },
                radiusMiles: 9,
            },
        },
    };
    assert.equal(isPendingQuestion(altered), false);
    assert.deepEqual(pendingFinalizedQuestion(altered), pending.finalized);
});

test("replacing a pending question rejects reused or colliding references", () => {
    const first = createPendingQuestion(radar("First"), {
        id: "ref-one",
        askedAt: "2026-01-01T10:00:00.000Z",
    });
    const second = createPendingQuestion(radar("Second"), {
        id: "ref-two",
        askedAt: "2026-01-01T10:05:00.000Z",
    });

    assert.equal(
        replacePendingQuestion([first, second], "ref-one", radar("Reused"), {
            id: "ref-one",
            askedAt: "2026-01-01T10:10:00.000Z",
        }),
        null
    );
    assert.equal(
        replacePendingQuestion([first, second], "ref-one", radar("Collided"), {
            id: "ref-two",
            askedAt: "2026-01-01T10:10:00.000Z",
        }),
        null
    );
    assert.deepEqual(
        [first, second].map(({ id }) => id),
        ["ref-one", "ref-two"]
    );
});

test("answering cannot record a duplicate clue reference or ambiguous pending id", () => {
    const pending = [
        createPendingQuestion(radar("First"), {
            id: "reused-ref",
            askedAt: "2026-01-01T10:00:00.000Z",
        }),
    ];
    const first = answerPendingQuestion(
        pending,
        "reused-ref",
        [],
        PLAYABLE,
        "keep",
        { id: "clue-one", answeredAt: "2026-01-01T11:00:00.000Z" }
    );
    assert.ok(first);

    const reused = addPendingQuestion(first.pending, radar("Again"), {
        id: "reused-ref",
        askedAt: "2026-01-01T10:05:00.000Z",
    });
    assert.equal(reused.length, 1);
    assert.equal(
        answerPendingQuestion(
            reused,
            "reused-ref",
            first.clues,
            PLAYABLE,
            "exclude",
            { id: "clue-two", answeredAt: "2026-01-01T11:05:00.000Z" }
        ),
        null
    );

    const duplicatePending = [
        createPendingQuestion(radar("One"), {
            id: "ambiguous",
            askedAt: "2026-01-01T10:00:00.000Z",
        }),
        createPendingQuestion(radar("Two"), {
            id: "ambiguous",
            askedAt: "2026-01-01T10:05:00.000Z",
        }),
    ];
    assert.equal(
        answerPendingQuestion(duplicatePending, "ambiguous", [], PLAYABLE, "keep"),
        null
    );
});

test("replacing a pending question retires the original and adds the new reference together", () => {
    const original = createPendingQuestion(radar("Original"), {
        id: "old-ref",
        askedAt: "2026-01-01T10:00:00.000Z",
    });
    const other = createPendingQuestion(radar("Other"), {
        id: "other-ref",
        askedAt: "2026-01-01T10:05:00.000Z",
    });
    const replacement = replacePendingQuestion(
        [original, other],
        "old-ref",
        radar("Corrected"),
        { id: "new-ref", askedAt: "2026-01-01T10:10:00.000Z" }
    );
    assert.ok(replacement);
    assert.deepEqual(replacement.replacement.id, "new-ref");
    assert.deepEqual(replacement.replacement.finalized?.reference, "new-ref");
    assert.deepEqual(replacement.pending.map(({ id }) => id), ["other-ref", "new-ref"]);
    assert.deepEqual(replacement.pending.map(({ question }) => question.label), [
        "Other",
        "Corrected",
    ]);
    assert.equal(replacePendingQuestion([other], "old-ref", radar("Late")), null);
});

test("answering a pending question records its reference on the clue", () => {
    const pending = [
        createPendingQuestion(radar("Referenced"), {
            id: "answer-ref",
            askedAt: "2026-01-01T10:00:00.000Z",
        }),
    ];
    const result = answerPendingQuestion(
        pending,
        "answer-ref",
        [],
        PLAYABLE,
        "keep",
        { id: "clue-ref", answeredAt: "2026-01-01T11:00:00.000Z" }
    );
    assert.ok(result);
    assert.equal(result.clues[0].reference, "answer-ref");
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
