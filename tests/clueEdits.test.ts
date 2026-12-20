import assert from "node:assert/strict";
import test from "node:test";

import { MapStatus } from "../src/consts/mapLayers.ts";
import { areaContains, searchAreaForClues, type Area, type Clue, type CluePoint } from "../src/utils/clues.ts";
import {
    applyQuestionEdit,
    matchingEditState,
    thermometerEditState,
} from "../src/utils/clueEdits.ts";
import {
    CURRENT_THERMOMETER_GEOMETRY_VERSION,
    LEGACY_THERMOMETER_GEOMETRY_VERSION,
} from "../src/utils/thermometerMetadata.ts";
import {
    thermometerQuestion,
    thermometerSides,
} from "../src/utils/thermometerQuestion.ts";
import type { ConfiguredQuestion } from "../src/utils/questionOutcome.ts";
import { TEST_PLAYABLE_AREA } from "./playableFixture.ts";

const AREA: Area = {
    type: "Polygon",
    coordinates: [
        [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
        ],
    ],
};

const MATCHING_CLUE: Clue = {
    id: "match-1",
    kind: "matching",
    label: "Hospital A",
    answer: "exclude",
    enabled: true,
    answeredAt: "2026-01-01T10:00:00.000Z",
    sourceKey: "landmark:6:-122.4:37.7",
    area: AREA,
    matching: {
        category: MapStatus.HOSPITALS,
        sourceKey: "landmark:6:-122.4:37.7",
        label: "Hospital A",
        anchor: { longitude: -122.4, latitude: 37.7 },
    },
};

test("editing a clue keeps its identity, answer, enabled state and answer time", () => {
    const question: ConfiguredQuestion = {
        kind: "matching",
        area: { ...AREA, coordinates: [[[2, 2], [3, 2], [3, 3], [2, 3], [2, 2]]] },
        label: "Hospital B",
        sourceKey: "landmark:6:-122.3:37.8",
        location: { point: { longitude: -122.3, latitude: 37.8 }, label: "Search point" },
        matching: {
            category: MapStatus.HOSPITALS,
            sourceKey: "landmark:6:-122.3:37.8",
            label: "Hospital B",
            anchor: { longitude: -122.3, latitude: 37.8 },
        },
    };

    const edited = applyQuestionEdit(MATCHING_CLUE, question);

    assert.equal(edited.id, MATCHING_CLUE.id);
    assert.equal(edited.answer, MATCHING_CLUE.answer);
    assert.equal(edited.enabled, MATCHING_CLUE.enabled);
    assert.equal(
        edited.answeredAt,
        MATCHING_CLUE.answeredAt,
        "the answer keeps its place in history"
    );
    assert.equal(edited.label, "Hospital B");
    assert.equal(edited.kind, "matching");
    assert.deepEqual(
        edited.kind === "matching" ? edited.matching : null,
        question.matching
    );
    assert.deepEqual(
        edited.kind === "matching" ? edited.area : null,
        question.area
    );
});

test("a thermometer edit persists its endpoints and target", () => {
    const clue: Clue = {
        id: "thermo-1",
        kind: "thermometer",
        label: "Thermometer · 1 mi",
        answer: "keep",
        enabled: true,
        answeredAt: "2026-01-01T10:01:00.000Z",
        area: AREA,
        sourceKey: "thermometer:pair:1",
        location: { point: { longitude: 0.5, latitude: 0.5 }, label: "Finish" },
        thermometer: {
            start: { longitude: 0, latitude: 0 },
            finish: { longitude: 0.5, latitude: 0.5 },
            target: 1,
        },
    };
    const question: ConfiguredQuestion = {
        kind: "thermometer",
        area: AREA,
        label: "Thermometer · 2 mi",
        sourceKey: "thermometer:pair:1",
        location: { point: { longitude: 0.6, latitude: 0.6 }, label: "Finish" },
        thermometer: {
            start: { longitude: 0.1, latitude: 0.1 },
            finish: { longitude: 0.6, latitude: 0.6 },
            target: 2,
        },
    };

    const edited = applyQuestionEdit(clue, question);

    assert.equal(edited.id, clue.id);
    assert.equal(edited.answeredAt, clue.answeredAt);
    assert.equal(edited.kind, "thermometer");
    assert.deepEqual(
        edited.kind === "thermometer" ? edited.thermometer : null,
        {
            ...question.thermometer,
            geometryVersion: CURRENT_THERMOMETER_GEOMETRY_VERSION,
        }
    );
});

test("matching edits restore saved metadata, or infer a category from an older clue", () => {
    assert.deepEqual(matchingEditState(MATCHING_CLUE), {
        category: MapStatus.HOSPITALS,
        anchor: { longitude: -122.4, latitude: 37.7 },
        sourceKey: "landmark:6:-122.4:37.7",
    });

    const legacyDistrict: Clue = {
        id: "old-district",
        kind: "matching",
        label: "District 9",
        answer: "keep",
        enabled: true,
        sourceKey: "district-9",
        area: AREA,
        location: { point: { longitude: -122.4, latitude: 37.7 }, label: "Logged location" },
    };
    assert.deepEqual(matchingEditState(legacyDistrict), {
        category: MapStatus.SUPERVISOR_DISTRICTS,
        anchor: { longitude: -122.4, latitude: 37.7 },
        sourceKey: "district-9",
    });

    const oldLandmark: Clue = {
        id: "old-landmark",
        kind: "matching",
        label: "Hospital A",
        answer: "keep",
        enabled: true,
        sourceKey: "landmark:6:-122.4:37.7",
        area: AREA,
    };
    assert.deepEqual(matchingEditState(oldLandmark), {
        category: MapStatus.HOSPITALS,
        anchor: { longitude: -122.4, latitude: 37.7 },
        sourceKey: "landmark:6:-122.4:37.7",
    });
});

test("thermometer edits restore endpoints and target, with a safe fallback", () => {
    const clue: Clue = {
        id: "thermo-1",
        kind: "thermometer",
        label: "Thermometer",
        answer: "keep",
        enabled: true,
        area: AREA,
        thermometer: {
            start: { longitude: 1, latitude: 2 },
            finish: { longitude: 3, latitude: 4 },
            target: 0.5,
        },
    };
    assert.deepEqual(thermometerEditState(clue), {
        kind: "thermometer",
        start: { longitude: 1, latitude: 2 },
        finish: { longitude: 3, latitude: 4 },
        target: "0.5",
    });

    const withoutMetadata: Clue = {
        id: "old-thermo",
        kind: "thermometer",
        label: "Thermometer",
        answer: "keep",
        enabled: true,
        area: AREA,
        location: { point: { longitude: 5, latitude: 6 }, label: "Finish" },
    };
    assert.deepEqual(thermometerEditState(withoutMetadata), {
        kind: "thermometer",
        start: null,
        finish: { longitude: 5, latitude: 6 },
        target: "1",
    });
});

const LEGACY_START: CluePoint = { longitude: -122.49, latitude: 37.72 };
const LEGACY_FINISH: CluePoint = { longitude: -122.37, latitude: 37.81 };
// Between the old projected divider and the geographic divider at 37.8 N.
const BETWEEN_DIVIDERS: CluePoint = {
    longitude: -122.4720380931098,
    latitude: 37.8,
};

function legacyThermometer(): Extract<Clue, { kind: "thermometer" }> {
    const sides = thermometerSides(
        LEGACY_START,
        LEGACY_FINISH,
        LEGACY_THERMOMETER_GEOMETRY_VERSION
    );
    assert.ok(sides);
    return {
        id: "legacy-thermo",
        kind: "thermometer",
        label: "Thermometer · 1 mi",
        answer: "keep",
        enabled: true,
        answeredAt: "2026-01-01T10:01:00.000Z",
        area: sides.finish,
        location: { point: { ...LEGACY_FINISH }, label: "Finish" },
        thermometer: {
            start: { ...LEGACY_START },
            finish: { ...LEGACY_FINISH },
            target: 1,
        },
    };
}

test("changing only the answer or target preserves a legacy thermometer geometry", () => {
    const clue = legacyThermometer();
    const geographicQuestion = thermometerQuestion(LEGACY_START, LEGACY_FINISH, 2);
    assert.ok(geographicQuestion?.kind === "thermometer");

    const targetOnly = applyQuestionEdit(clue, geographicQuestion);
    assert.equal(targetOnly.kind, "thermometer");
    if (targetOnly.kind !== "thermometer") return;
    assert.deepEqual(targetOnly.area, clue.area);
    assert.equal(targetOnly.thermometer?.target, 2);
    assert.equal(targetOnly.thermometer?.geometryVersion, undefined);
    assert.equal(areaContains(targetOnly.area, BETWEEN_DIVIDERS), false);

    const answerOnly = applyQuestionEdit(clue, geographicQuestion, "exclude");
    assert.equal(answerOnly.kind, "thermometer");
    if (answerOnly.kind !== "thermometer") return;
    assert.equal(answerOnly.answer, "exclude");
    assert.deepEqual(answerOnly.area, clue.area);
    const remaining = searchAreaForClues([answerOnly], TEST_PLAYABLE_AREA).area;
    assert.ok(remaining);
    assert.equal(
        areaContains(remaining, BETWEEN_DIVIDERS),
        true,
        "the legacy start side still contains points between the old and new dividers"
    );
});

test("correcting a thermometer endpoint rebuilds the clue with geographic geometry", () => {
    const clue = legacyThermometer();
    const correctedFinish: CluePoint = { longitude: -122.36, latitude: 37.8 };
    const corrected = thermometerQuestion(LEGACY_START, correctedFinish, 2);
    assert.ok(corrected?.kind === "thermometer");

    const edited = applyQuestionEdit(clue, corrected);
    assert.equal(edited.kind, "thermometer");
    if (edited.kind !== "thermometer") return;
    assert.equal(edited.id, clue.id);
    assert.equal(edited.answeredAt, clue.answeredAt);
    assert.deepEqual(edited.area, corrected.area);
    assert.equal(
        edited.thermometer?.geometryVersion,
        CURRENT_THERMOMETER_GEOMETRY_VERSION
    );
    assert.deepEqual(edited.thermometer, corrected.thermometer);
});

test("a geographic thermometer edit keeps its version when endpoints stay fixed", () => {
    const original = thermometerQuestion(LEGACY_START, LEGACY_FINISH, 1);
    assert.ok(original?.kind === "thermometer");
    const metadata = original.thermometer;
    assert.equal(metadata?.geometryVersion, CURRENT_THERMOMETER_GEOMETRY_VERSION);
    const clue: Extract<Clue, { kind: "thermometer" }> = {
        id: "geo-thermo",
        kind: "thermometer",
        label: original.label ?? "Thermometer",
        answer: "keep",
        enabled: true,
        answeredAt: "2026-01-01T10:01:00.000Z",
        area: original.area,
        location: original.location,
        thermometer: metadata,
    };
    const next = thermometerQuestion(LEGACY_START, LEGACY_FINISH, 2);
    assert.ok(next?.kind === "thermometer");

    const edited = applyQuestionEdit(clue, next);
    assert.equal(edited.kind, "thermometer");
    if (edited.kind !== "thermometer") return;
    assert.deepEqual(edited.area, clue.area);
    assert.equal(edited.thermometer?.target, 2);
    assert.equal(
        edited.thermometer?.geometryVersion,
        CURRENT_THERMOMETER_GEOMETRY_VERSION
    );
});
