import assert from "node:assert/strict";
import test from "node:test";

import {
    MATCHING_STEP_IDS,
    RADAR_STEP_IDS,
    THERMOMETER_STEP_IDS,
    guidedStepIndex,
    initialMatchingStep,
    initialRadarStep,
    initialThermometerStep,
    matchingPrompt,
    matchingSelectionAutoAdvances,
    matchingStepLabels,
    nextMatchingStepAfterCategory,
    nextMatchingStepAfterSelection,
    nextRadarStepAfterOrigin,
    nextRadarStepAfterRadius,
    nextThermometerStepAfterDistance,
    nextThermometerStepAfterFinish,
    nextThermometerStepAfterStart,
    radarPrompt,
    radarStepLabels,
    thermometerPlacementAutoAdvances,
    thermometerPrompt,
    thermometerStepLabels,
} from "../src/components/GuidedQuestion/steps.ts";

test("guided sheets expose short labels and one clear prompt per step", () => {
    assert.deepEqual(RADAR_STEP_IDS, ["radius", "origin", "preview"]);
    assert.deepEqual(radarStepLabels(), ["Radius", "Origin", "Preview"]);
    assert.equal(radarPrompt("origin"), "Confirm the center");
    assert.equal(radarPrompt("radius"), "Choose a radius");
    assert.equal(radarPrompt("preview"), "Preview question");

    assert.deepEqual(MATCHING_STEP_IDS, ["category", "selection", "preview"]);
    assert.deepEqual(matchingStepLabels(false), ["Category", "Landmark", "Preview"]);
    assert.deepEqual(matchingStepLabels(true), ["Category", "District", "Preview"]);
    assert.equal(matchingPrompt("category", false), "Choose a category");
    assert.equal(matchingPrompt("selection", false), "Choose the landmark");
    assert.equal(matchingPrompt("selection", true), "Choose the district");

    assert.deepEqual(THERMOMETER_STEP_IDS, ["distance", "start", "finish", "preview"]);
    assert.deepEqual(
        thermometerStepLabels(),
        ["Distance", "Start", "Finish", "Preview"]
    );
    assert.equal(thermometerPrompt("distance", false), "How far will you walk?");
    assert.equal(thermometerPrompt("start", false), "Choose the start");
    assert.equal(thermometerPrompt("finish", false), "Place the finish");
    assert.equal(thermometerPrompt("finish", true), "Confirm the finish");
});

test("Radar confirms the origin after choosing a radius", () => {
    assert.equal(nextRadarStepAfterRadius(), "origin");
    assert.equal(nextRadarStepAfterOrigin(), "preview");
});

test("Radar editing opens on origin while new questions and corrections open on radius", () => {
    assert.equal(initialRadarStep({ editing: true }), "origin");
    assert.equal(initialRadarStep({ editing: false }), "radius");
});

test("matching starts at category and advances to selection then preview", () => {
    assert.equal(initialMatchingStep(), "category");
    assert.equal(nextMatchingStepAfterCategory(), "selection");
    assert.equal(nextMatchingStepAfterSelection(), "preview");
});

test("thermometer skips the fixed start for an active walk", () => {
    assert.equal(initialThermometerStep({ liveWalk: false, walkConfirmed: false }), "distance");
    assert.equal(initialThermometerStep({ liveWalk: true, walkConfirmed: false }), "finish");
    assert.equal(initialThermometerStep({ liveWalk: true, walkConfirmed: true }), "preview");
    assert.equal(nextThermometerStepAfterStart(), "finish");
    assert.equal(nextThermometerStepAfterFinish(), "preview");
});

test("thermometer distance skips settled steps and preserves edits", () => {
    assert.equal(
        nextThermometerStepAfterDistance({
            liveWalk: false,
            walkConfirmed: false,
            editing: false,
            hasStart: true,
            hasFinish: true,
        }),
        "start"
    );
    assert.equal(
        nextThermometerStepAfterDistance({
            liveWalk: false,
            walkConfirmed: false,
            editing: true,
            hasStart: true,
            hasFinish: true,
        }),
        "preview"
    );
    assert.equal(
        nextThermometerStepAfterDistance({
            liveWalk: true,
            walkConfirmed: false,
            editing: false,
            hasStart: true,
            hasFinish: false,
        }),
        "finish"
    );
    assert.equal(
        nextThermometerStepAfterDistance({
            liveWalk: true,
            walkConfirmed: true,
            editing: false,
            hasStart: true,
            hasFinish: true,
        }),
        "preview"
    );
});

test("guide indexes clamp unknown steps instead of scrolling horizontally", () => {
    assert.equal(guidedStepIndex(RADAR_STEP_IDS, "preview"), 2);
    assert.equal(guidedStepIndex(RADAR_STEP_IDS, "unknown"), 0);
});

test("matching marker taps auto advance but map placement waits for confirmation", () => {
    const markerTap = matchingSelectionAutoAdvances({
        step: "selection",
        wasPlacing: false,
        isPlacing: false,
        crosshairMode: false,
        anchorChanged: false,
        categoryChanged: false,
        selectionChanged: true,
        hasSelection: true,
    });
    assert.equal(markerTap, true);

    const desktopMapClick = matchingSelectionAutoAdvances({
        step: "selection",
        wasPlacing: true,
        isPlacing: false,
        crosshairMode: false,
        anchorChanged: true,
        categoryChanged: false,
        selectionChanged: true,
        hasSelection: true,
    });
    assert.equal(desktopMapClick, false);

    const phoneCrosshair = matchingSelectionAutoAdvances({
        step: "selection",
        wasPlacing: true,
        isPlacing: false,
        crosshairMode: true,
        anchorChanged: true,
        categoryChanged: false,
        selectionChanged: true,
        hasSelection: true,
    });
    assert.equal(phoneCrosshair, true);

    const categoryChange = matchingSelectionAutoAdvances({
        step: "selection",
        wasPlacing: false,
        isPlacing: false,
        crosshairMode: false,
        anchorChanged: true,
        categoryChanged: true,
        selectionChanged: true,
        hasSelection: true,
    });
    assert.equal(categoryChange, false);
});

test("thermometer map confirmation advances only after an explicit confirm", () => {
    assert.equal(
        thermometerPlacementAutoAdvances({
            endpoint: "start",
            step: "start",
            crosshairMode: false,
            endpointChanged: true,
            liveWalk: false,
        }),
        null
    );
    assert.equal(
        thermometerPlacementAutoAdvances({
            endpoint: "start",
            step: "start",
            crosshairMode: true,
            endpointChanged: true,
            liveWalk: false,
        }),
        "finish"
    );
    assert.equal(
        thermometerPlacementAutoAdvances({
            endpoint: "finish",
            step: "finish",
            crosshairMode: true,
            endpointChanged: true,
            liveWalk: false,
        }),
        "preview"
    );
    assert.equal(
        thermometerPlacementAutoAdvances({
            endpoint: "finish",
            step: "finish",
            crosshairMode: true,
            endpointChanged: true,
            liveWalk: true,
        }),
        null
    );
    assert.equal(
        thermometerPlacementAutoAdvances({
            endpoint: "finish",
            step: "finish",
            crosshairMode: true,
            endpointChanged: false,
            liveWalk: false,
        }),
        null
    );
});
