import assert from "node:assert/strict";
import test from "node:test";

import { areaContains, type CluePoint } from "../src/utils/clues.ts";
import {
    hiderAnswerLabel,
    hiderAnswerOptions,
    hiderAssistanceFor,
} from "../src/utils/hiderAssistance.ts";
import { radarMapGeometry } from "../src/utils/radarQuestion.ts";
import { thermometerSides } from "../src/utils/thermometerQuestion.ts";
import { TEST_PLAYABLE_AREA } from "./playableFixture.ts";

const CENTER: CluePoint = { longitude: -122.43, latitude: 37.76 };
const PIN: CluePoint = { longitude: -122.45, latitude: 37.77 };

test("every supported question offers both legal manual answers", () => {
    assert.deepEqual(hiderAnswerOptions("radar"), [
        { answer: "keep", label: "Inside" },
        { answer: "exclude", label: "Outside" },
    ]);
    assert.deepEqual(hiderAnswerOptions("matching"), [
        { answer: "keep", label: "Same" },
        { answer: "exclude", label: "Different" },
    ]);
    assert.deepEqual(hiderAnswerOptions("thermometer"), [
        { answer: "keep", label: "Hotter" },
        { answer: "exclude", label: "Colder" },
    ]);
    for (const kind of ["radar", "matching", "thermometer"] as const) {
        for (const option of hiderAnswerOptions(kind)) {
            assert.equal(hiderAnswerLabel(kind, option.answer), option.label);
        }
    }
});

test("Radar assistance maps the shared suggestion and full-circle geometry without leaking the pin", () => {
    const question = {
        kind: "radar" as const,
        center: CENTER,
        radiusMiles: 2,
    };
    const result = hiderAssistanceFor(question, PIN, null, TEST_PLAYABLE_AREA);
    assert.equal(result.kind, "radar");
    if (result.kind !== "radar") return;
    assert.equal(result.suggestion, "keep");
    assert.equal("suggestionLabel" in result, false);
    assert.equal(result.explanation, null);
    assert.deepEqual(
        result.geometry,
        radarMapGeometry(question, TEST_PLAYABLE_AREA)
    );
    const serialized = JSON.stringify(result);
    assert.equal("hiderPoint" in result, false);
    assert.equal("pin" in result, false);
    assert.equal(serialized.includes(JSON.stringify(PIN)), false);

    const noPin = hiderAssistanceFor(question, null, null, TEST_PLAYABLE_AREA);
    assert.equal(noPin.kind, "radar");
    if (noPin.kind !== "radar") return;
    assert.equal(noPin.suggestion, null);
    assert.match(noPin.explanation ?? "", /Hider location/);
});

test("Radar map geometry is the full circle unless the radius reaches the antipode", () => {
    const question = {
        kind: "radar" as const,
        center: CENTER,
        radiusMiles: 8,
    };
    const result = hiderAssistanceFor(question, PIN, null, TEST_PLAYABLE_AREA);
    assert.equal(result.kind, "radar");
    if (result.kind !== "radar") return;
    assert.ok(result.geometry);
    // The full circle reaches far outside the small test playable fixture.
    assert.equal(
        areaContains(result.geometry.circle, {
            longitude: CENTER.longitude + 0.12,
            latitude: CENTER.latitude,
        }),
        true
    );
});

test("Thermometer assistance explains ties and missing pins and uses the geographic divider", () => {
    const start = { longitude: -122.46, latitude: 37.76 };
    const finish = { longitude: -122.40, latitude: 37.76 };
    const midpoint = { longitude: -122.43, latitude: 37.76 };
    const question = { kind: "thermometer" as const, start, finish };

    const tie = hiderAssistanceFor(question, midpoint, null, TEST_PLAYABLE_AREA);
    assert.equal(tie.kind, "thermometer");
    if (tie.kind !== "thermometer") return;
    assert.equal(tie.suggestion, null);
    assert.match(tie.explanation ?? "", /equally distant/);
    assert.deepEqual(tie.sides, thermometerSides(start, finish));

    const hotter = hiderAssistanceFor(question, { longitude: -122.41, latitude: 37.76 }, null, TEST_PLAYABLE_AREA);
    assert.equal(hotter.kind, "thermometer");
    if (hotter.kind !== "thermometer") return;
    assert.equal(hotter.suggestion, "keep");

    const colder = hiderAssistanceFor(question, { longitude: -122.45, latitude: 37.76 }, null, TEST_PLAYABLE_AREA);
    assert.equal(colder.kind, "thermometer");
    if (colder.kind !== "thermometer") return;
    assert.equal(colder.suggestion, "exclude");

    const noPin = hiderAssistanceFor(question, null, null, TEST_PLAYABLE_AREA);
    assert.equal(noPin.kind, "thermometer");
    if (noPin.kind !== "thermometer") return;
    assert.equal(noPin.suggestion, null);
    assert.match(noPin.explanation ?? "", /Hider location/);
});

test("Matching assistance delegates to the shared revision comparison and keeps manual answers available", () => {
    const question = {
        kind: "matching" as const,
        category: 1,
        selection: {
            type: "landmark" as const,
            id: "landmark:1:-122.43:37.76",
            name: "Somewhere",
        },
        revision: null,
    };
    const result = hiderAssistanceFor(question, PIN, {
        landmarks: [{ longitude: -122.43, latitude: 37.76, name: "Somewhere" }],
        districts: null,
    }, TEST_PLAYABLE_AREA);
    assert.equal(result.kind, "matching");
    if (result.kind !== "matching") return;
    assert.equal(result.suggestion, null);
    assert.equal(result.assistance.requiresManualChoice, true);
    assert.equal(result.assistance.reason, "unknown-revision");
    assert.match(result.explanation ?? "", /revision/i);
});
