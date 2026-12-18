import assert from "node:assert/strict";
import test from "node:test";

import {
    areaContains,
    radarArea,
    type CluePoint,
} from "../src/utils/clues.ts";
import {
    parseRadarQuestion,
    radarMapGeometry,
    suggestRadarAnswer,
} from "../src/utils/radarQuestion.ts";
import { thermometerDistanceMiles } from "../src/utils/thermometerQuestion.ts";
import { TEST_PLAYABLE_AREA } from "./playableFixture.ts";

const CENTER: CluePoint = { longitude: -122.43, latitude: 37.76 };
const PIN: CluePoint = { longitude: -122.45, latitude: 37.77 };

function distance(): number {
    return thermometerDistanceMiles(CENTER, PIN);
}

test("a confirmed pin inside the asked radius is suggested Inside", () => {
    const question = {
        kind: "radar" as const,
        center: CENTER,
        radiusMiles: distance() + 0.5,
    };
    assert.deepEqual(suggestRadarAnswer(question, PIN), {
        status: "suggested",
        answer: "keep",
        verdict: "inside",
    });
});

test("a confirmed pin outside the asked radius is suggested Outside", () => {
    const question = {
        kind: "radar" as const,
        center: CENTER,
        radiusMiles: distance() - 0.5,
    };
    assert.deepEqual(suggestRadarAnswer(question, PIN), {
        status: "suggested",
        answer: "exclude",
        verdict: "outside",
    });
});

test("a pin exactly on the asked radius is Inside", () => {
    const question = {
        kind: "radar" as const,
        center: CENTER,
        radiusMiles: distance(),
    };
    assert.deepEqual(suggestRadarAnswer(question, PIN), {
        status: "suggested",
        answer: "keep",
        verdict: "inside",
    });
});

test("small differences around the boundary are decided without a buffer", () => {
    const exact = distance();
    const epsilon = 1e-6;

    assert.deepEqual(
        suggestRadarAnswer(
            { kind: "radar", center: CENTER, radiusMiles: exact + epsilon },
            PIN
        ),
        { status: "suggested", answer: "keep", verdict: "inside" }
    );
    assert.deepEqual(
        suggestRadarAnswer(
            { kind: "radar", center: CENTER, radiusMiles: exact - epsilon },
            PIN
        ),
        { status: "suggested", answer: "exclude", verdict: "outside" }
    );

    // A pin at the center is zero miles away and inside any positive radius.
    assert.deepEqual(
        suggestRadarAnswer(
            { kind: "radar", center: CENTER, radiusMiles: 10 },
            { ...CENTER }
        ),
        { status: "suggested", answer: "keep", verdict: "inside" }
    );
});

test("no confirmed pin never produces a suggestion", () => {
    const question = { kind: "radar", center: CENTER, radiusMiles: 1 };
    assert.deepEqual(suggestRadarAnswer(question, null), {
        status: "unavailable",
        reason: "no-pin",
    });
    assert.deepEqual(suggestRadarAnswer(question, undefined), {
        status: "unavailable",
        reason: "no-pin",
    });
});

test("invalid question input is unavailable even with a confirmed pin", () => {
    const malformed = [
        null,
        undefined,
        {},
        { kind: "thermometer", center: CENTER, radiusMiles: 1 },
        { kind: "radar", center: { longitude: 200, latitude: 37.76 }, radiusMiles: 1 },
        { kind: "radar", center: CENTER, radiusMiles: 0 },
        { kind: "radar", center: CENTER, radiusMiles: -1 },
        { kind: "radar", center: CENTER, radiusMiles: Number.NaN },
        { kind: "radar", center: CENTER, radiusMiles: Number.POSITIVE_INFINITY },
        { kind: "radar", center: CENTER, radiusMiles: "1" },
        { kind: "radar", center: CENTER, radius: 1, units: "miles" },
        { kind: "radar", center: CENTER, radiusMiles: 1, units: "km" },
    ];
    for (const input of malformed) {
        assert.equal(parseRadarQuestion(input), null, `rejects ${JSON.stringify(input)}`);
        assert.deepEqual(suggestRadarAnswer(input, PIN), {
            status: "unavailable",
            reason: "invalid-question",
        });
    }
});

test("radar question validation accepts the stored miles convention and clones the center", () => {
    const parsed = parseRadarQuestion({
        kind: "radar",
        center: CENTER,
        radiusMiles: 1.5,
    });
    assert.ok(parsed);
    assert.deepEqual(parsed, {
        kind: "radar",
        center: CENTER,
        radiusMiles: 1.5,
    });
    assert.notEqual(parsed.center, CENTER);

    assert.deepEqual(
        parseRadarQuestion({
            kind: "radar",
            center: CENTER,
            radiusMiles: 1.5,
            units: "miles",
        }),
        {
            kind: "radar",
            center: CENTER,
            radiusMiles: 1.5,
        }
    );
});

test("map geometry exposes the asked circle, center, and radius label without a measuring line or pin", () => {
    const question = {
        kind: "radar" as const,
        center: CENTER,
        radiusMiles: 1.5,
    };
    const geometry = radarMapGeometry(question, TEST_PLAYABLE_AREA);
    assert.ok(geometry);
    assert.deepEqual(geometry.center, CENTER);
    assert.equal(geometry.radiusMiles, 1.5);
    assert.equal(geometry.radiusLabel, "1.5 mi");
    assert.equal(geometry.circle.type, "Polygon");
    assert.deepEqual(
        geometry.circle,
        radarArea(CENTER, 1.5, TEST_PLAYABLE_AREA)
    );
    assert.equal(areaContains(geometry.circle, CENTER), true);
    assert.equal(
        areaContains(geometry.circle, {
            longitude: -122.50,
            latitude: 37.76,
        }),
        false
    );
    assert.deepEqual(Object.keys(geometry).sort(), [
        "center",
        "circle",
        "radiusLabel",
        "radiusMiles",
    ]);
    assert.equal(radarMapGeometry(null, TEST_PLAYABLE_AREA), null);
});

test("suggestion output contains no pin coordinates or intermediate distance", () => {
    const result = suggestRadarAnswer(
        { kind: "radar", center: CENTER, radiusMiles: 1.5 },
        PIN
    );
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes(String(PIN.longitude)), false);
    assert.equal(serialized.includes(String(PIN.latitude)), false);
    assert.equal("distanceMiles" in result, false);
    assert.equal("pin" in result, false);
});
