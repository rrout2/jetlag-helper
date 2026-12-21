import assert from "node:assert/strict";
import test from "node:test";
import { MapStatus } from "../src/consts/mapLayers.ts";
import type { Clue } from "../src/utils/clues.ts";
import type { QuestionDraft } from "../src/utils/questionDraft.ts";
import {
    DEFAULT_RADAR_RADIUS,
    emptyQuestionForms,
    questionFormsForClue,
    questionFormsForNewQuestion,
    questionFormsFromDraft,
    resetMatchingForm,
    resetQuestionForms,
    resetQuestionPlacement,
    resetRadarForm,
    resetThermometerForm,
    setMatchingPlacement,
    setRadarPlacement,
    setThermometerPlacement,
} from "../src/utils/questionForms.ts";
import { DEFAULT_THERMOMETER_TARGET } from "../src/utils/thermometerQuestion.ts";

const RADAR_DRAFT: QuestionDraft = {
    kind: "radar",
    center: { longitude: -122.4194, latitude: 37.7749 },
    radius: "3",
};

test("the form state loads each saved draft into its own question type", () => {
    const radar = questionFormsFromDraft(RADAR_DRAFT);
    assert.deepEqual(radar.radarCenter, RADAR_DRAFT.center);
    assert.equal(radar.radarRadius, "3");

    const matching = questionFormsFromDraft({
        kind: "matching",
        category: MapStatus.LIBRARIES,
        anchor: { longitude: -122.4, latitude: 37.7 },
        selection: { sourceKey: "landmark:8:1:2", label: "Library", point: null },
    });
    // The saved category only paints once the draft is resumed.
    assert.equal(matching.matchingCategory, null);
    assert.deepEqual(matching.matchingAnchor, { longitude: -122.4, latitude: 37.7 });
    assert.equal(matching.matchingChosenKey, "landmark:8:1:2");

    const thermometer = questionFormsFromDraft({
        kind: "thermometer",
        start: { longitude: -122.4, latitude: 37.7 },
        finish: null,
        target: "2",
    });
    assert.equal(thermometer.thermometerTarget, "2");
    assert.equal(thermometer.thermometerFinish, null);

    assert.deepEqual(questionFormsFromDraft(null), emptyQuestionForms());
});

test("each question form resets only its own fields", () => {
    const base = {
        ...emptyQuestionForms(),
        radarCenter: { longitude: -122.4, latitude: 37.7 },
        radarRadius: "5",
        isPlacingRadar: true,
        radarPreviewAnswer: "exclude" as const,
        matchingCategory: MapStatus.HOSPITALS,
        matchingAnchor: { longitude: -122.41, latitude: 37.71 },
        matchingChosenKey: "landmark:6:1:2",
        isPlacingMatching: true,
        matchingPreviewAnswer: "exclude" as const,
        thermometerStart: { longitude: -122.42, latitude: 37.72 },
        thermometerFinish: { longitude: -122.43, latitude: 37.73 },
        thermometerTarget: "2",
        thermometerPlacing: "finish" as const,
        thermometerError: "must differ",
        thermometerPreviewAnswer: "exclude" as const,
    };

    const radar = resetRadarForm(base);
    assert.equal(radar.radarCenter, null);
    assert.equal(radar.radarRadius, DEFAULT_RADAR_RADIUS);
    assert.equal(radar.isPlacingRadar, false);
    assert.equal(radar.radarPreviewAnswer, "keep");
    assert.deepEqual(radar.matchingAnchor, base.matchingAnchor);
    assert.equal(radar.thermometerTarget, "2");

    const matching = resetMatchingForm(base);
    assert.equal(matching.matchingCategory, null);
    assert.equal(matching.matchingAnchor, null);
    assert.equal(matching.matchingChosenKey, null);
    assert.equal(matching.isPlacingMatching, false);
    assert.deepEqual(matching.radarCenter, base.radarCenter);

    const thermometer = resetThermometerForm(base);
    assert.equal(thermometer.thermometerStart, null);
    assert.equal(thermometer.thermometerFinish, null);
    assert.equal(thermometer.thermometerTarget, DEFAULT_THERMOMETER_TARGET);
    assert.equal(thermometer.thermometerPlacing, null);
    assert.equal(thermometer.thermometerError, null);
    assert.equal(thermometer.thermometerPreviewAnswer, "keep");
    assert.equal(thermometer.matchingCategory, MapStatus.HOSPITALS);
});

test("the full reset returns a fresh state for every question type", () => {
    assert.deepEqual(
        resetQuestionForms(),
        emptyQuestionForms()
    );
    // Resetting each type in turn is exactly the full reset, so the shared
    // composition cannot drift from the per-type lifecycle resets.
    const dirty = {
        ...emptyQuestionForms(),
        radarRadius: "9",
        matchingCategory: MapStatus.THEATERS,
        thermometerError: "boom",
    };
    assert.deepEqual(
        resetRadarForm(resetMatchingForm(resetThermometerForm(dirty))),
        emptyQuestionForms()
    );
});

test("closing a question clears placement without losing its configuration", () => {
    const base = {
        ...emptyQuestionForms(),
        radarCenter: { longitude: -122.4, latitude: 37.7 },
        isPlacingRadar: true,
        matchingAnchor: { longitude: -122.41, latitude: 37.71 },
        thermometerStart: { longitude: -122.42, latitude: 37.72 },
    };
    const closed = resetQuestionPlacement(base);
    assert.equal(closed.isPlacingRadar, false);
    assert.equal(closed.isPlacingMatching, false);
    assert.equal(closed.thermometerPlacing, null);
    assert.deepEqual(closed.radarCenter, base.radarCenter);
    assert.deepEqual(closed.thermometerStart, base.thermometerStart);
});

test("only one question type can place a point at a time", () => {
    const base = {
        ...emptyQuestionForms(),
        matchingAnchor: { longitude: -122.41, latitude: 37.71 },
    };
    const matching = setMatchingPlacement(setRadarPlacement(base, true), true);
    assert.equal(matching.isPlacingMatching, true);
    assert.equal(matching.isPlacingRadar, false);
    assert.equal(matching.thermometerPlacing, null);

    const thermometer = setThermometerPlacement(matching, "finish");
    assert.equal(thermometer.thermometerPlacing, "finish");
    assert.equal(thermometer.isPlacingMatching, false);
    assert.equal(thermometer.thermometerError, null);
});

test("opening a new question restores its saved draft and drops a temporary layer", () => {
    const stray = {
        ...emptyQuestionForms(),
        matchingCategory: MapStatus.THEATERS,
        matchingChosenKey: "landmark:2:0:0",
        isPlacingMatching: true,
    };
    const reopened = questionFormsForNewQuestion(stray, "radar", RADAR_DRAFT);
    assert.deepEqual(reopened.radarCenter, RADAR_DRAFT.center);
    assert.equal(reopened.radarRadius, "3");
    assert.equal(reopened.matchingCategory, null);
    assert.equal(reopened.matchingChosenKey, null);
    assert.equal(reopened.isPlacingMatching, false);

    const blank = questionFormsForNewQuestion(stray, "thermometer", null);
    assert.equal(blank.thermometerStart, null);
    assert.equal(blank.thermometerTarget, DEFAULT_THERMOMETER_TARGET);
    assert.equal(blank.thermometerPlacing, null);
    assert.equal(blank.thermometerError, null);
    assert.equal(blank.thermometerPreviewAnswer, "keep");
    assert.equal(blank.matchingCategory, null);

    const matchingDraft: QuestionDraft = {
        kind: "matching",
        category: MapStatus.HOSPITALS,
        anchor: { longitude: -122.4, latitude: 37.7 },
        selection: { sourceKey: "landmark:6:1:2", label: "Hospital", point: null },
    };
    const matching = questionFormsForNewQuestion(stray, "matching", matchingDraft);
    assert.equal(matching.matchingCategory, MapStatus.HOSPITALS);
    assert.equal(matching.matchingChosenKey, "landmark:6:1:2");
    assert.equal(matching.matchingPreviewAnswer, "keep");
});

test("an editor loads the recorded clue without replacing another form's draft", () => {
    const radar: Clue = {
        id: "r1",
        kind: "radar",
        label: "Radar",
        answer: "exclude",
        enabled: true,
        center: { longitude: -122.41, latitude: 37.71 },
        radiusMiles: 2,
    };
    const base = {
        ...emptyQuestionForms(),
        matchingAnchor: { longitude: -122.4, latitude: 37.7 },
        thermometerTarget: "4",
    };
    const editingRadar = questionFormsForClue(base, radar);
    assert.deepEqual(editingRadar.radarCenter, radar.center);
    assert.equal(editingRadar.radarRadius, "2");
    assert.equal(editingRadar.isPlacingRadar, false);
    assert.equal(editingRadar.radarPreviewAnswer, radar.answer);
    assert.deepEqual(editingRadar.matchingAnchor, base.matchingAnchor);

    const keepRadar: Clue = { ...radar, answer: "keep" };
    const stalePreviewBase = {
        ...base,
        radarPreviewAnswer: "exclude" as const,
    };
    assert.equal(
        questionFormsForClue(stalePreviewBase, keepRadar).radarPreviewAnswer,
        "keep"
    );

    const matching: Clue = {
        id: "m1",
        kind: "matching",
        label: "Hospitals",
        answer: "exclude",
        enabled: true,
        sourceKey: "landmark:6:-122.45:37.78",
        location: {
            point: { longitude: -122.4, latitude: 37.7 },
            label: "Search point",
        },
        area: {
            type: "Polygon",
            coordinates: [[
                [-122.46, 37.77], [-122.44, 37.77], [-122.44, 37.79],
                [-122.46, 37.79], [-122.46, 37.77],
            ]],
        },
    };
    const editingMatching = questionFormsForClue(base, matching);
    assert.equal(editingMatching.matchingCategory, MapStatus.HOSPITALS);
    assert.equal(editingMatching.matchingChosenKey, matching.sourceKey);
    assert.equal(editingMatching.matchingPreviewAnswer, "exclude");

    const thermometer: Clue = {
        id: "t1",
        kind: "thermometer",
        label: "Thermometer",
        answer: "keep",
        enabled: true,
        area: matching.area,
        thermometer: {
            start: { longitude: -122.45, latitude: 37.77 },
            finish: { longitude: -122.41, latitude: 37.77 },
            target: 1.5,
        },
    };
    const editingThermometer = questionFormsForClue(base, thermometer);
    assert.equal(editingThermometer.thermometerTarget, "1.5");
    assert.equal(editingThermometer.thermometerPreviewAnswer, "keep");
    assert.equal(editingThermometer.thermometerPlacing, null);
    assert.equal(editingThermometer.thermometerError, null);
});
