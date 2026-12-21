import assert from "node:assert/strict";

import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/node";

import {
    areaContains,
    clueArea,
    remainingFraction,
    searchAreaForClues,
    type Area,
    type Clue,
    type CluePoint,
} from "../src/utils/clues.ts";
import {
    previewQuestionOutcomes,
    recordQuestionAnswer,
    type ConfiguredQuestion,
} from "../src/utils/questionOutcome.ts";
import { describeAnswerImpact } from "../src/utils/answerImpact.ts";
import { BOTTOM_RIGHT, TOP_LEFT } from "../src/consts/coordinates.ts";
import { TEST_PLAYABLE_AREA } from "./playableFixture.ts";

const PLAYABLE: Area = TEST_PLAYABLE_AREA;

// A 10x10 grid of interior probe points over the SF playable rectangle plus
// the question center covers inside, outside, and edge-clipped outcomes.
function probes(center: CluePoint): CluePoint[] {
    const points: CluePoint[] = [center];
    for (let i = 1; i <= 4; i++) {
        for (let j = 1; j <= 4; j++) {
            points.push({
                longitude:
                    TOP_LEFT.longitude +
                    ((BOTTOM_RIGHT.longitude - TOP_LEFT.longitude) * i) / 5,
                latitude:
                    BOTTOM_RIGHT.latitude +
                    ((TOP_LEFT.latitude - BOTTOM_RIGHT.latitude) * j) / 5,
            });
        }
    }
    return points;
}

const centerGen = gen
    .tuple(
        gen.int({ min: 0, max: 20 }),
        gen.int({ min: 0, max: 20 })
    )
    .map(([lonStep, latStep]) => ({
        longitude: -122.57 + lonStep * 0.013,
        latitude: 37.66 + latStep * 0.011,
    }));

const radiusGen = gen.int({ min: 1, max: 80 }).map((step) => step / 10);

const questionGen = gen
    .tuple(centerGen, radiusGen)
    .map(([center, radiusMiles]): ConfiguredQuestion => ({
        kind: "radar",
        center,
        radiusMiles,
    }))
    .label("radar-question");

const cluesGen = gen
    .array(
        gen.tuple(gen.int({ min: 0, max: 1 }), centerGen, radiusGen),
        { minLength: 0, maxLength: 2 }
    )
    .map((items): Clue[] =>
        items.map(([answerIndex, center, radiusMiles], index) => ({
            id: `existing-${index}`,
            label: `Existing ${index}`,
            answer: answerIndex === 0 ? "keep" : "exclude",
            enabled: true,
            kind: "radar",
            center,
            radiusMiles,
        }))
    )
    .label("existing-clues");

function fractionOrZero(area: Area | null): number {
    if (area === null) return 0;
    return remainingFraction(PLAYABLE, area) ?? 0;
}

propTest(
    "preview outcomes partition the current possible area",
    { seed: 20261220, maxRuns: 60 },
    property(cluesGen, questionGen, (clues, question) => {
        const preview = previewQuestionOutcomes(question, clues, PLAYABLE);
        if (preview.current.area === null) return;

        const keep = preview.keep.fractionOfCurrent;
        const exclude = preview.exclude.fractionOfCurrent;
        assert.notEqual(keep, null);
        assert.notEqual(exclude, null);
        assert.ok(keep! >= 0 && keep! <= 1, `keep out of range: ${keep}`);
        assert.ok(
            exclude! >= 0 && exclude! <= 1,
            `exclude out of range: ${exclude}`
        );
        assert.ok(
            Math.abs(keep! + exclude! - 1) <= 0.01,
            `keep ${keep} + exclude ${exclude} = ${keep! + exclude!}`
        );
    })
);

propTest(
    "recording an answer agrees with its preview on probe points",
    { seed: 20261221, maxRuns: 60 },
    property(cluesGen, questionGen, (clues, question) => {
        const preview = previewQuestionOutcomes(question, clues, PLAYABLE);
        const points = probes(question.center);

        for (const answer of ["keep", "exclude"] as const) {
            const expected = preview[answer];
            const { clues: recorded, record } = recordQuestionAnswer(
                question,
                clues,
                PLAYABLE,
                answer,
                {
                    id: `answer-${answer}`,
                    answeredAt: "2026-01-01T00:00:00.000Z",
                }
            );
            const actual = searchAreaForClues(recorded, PLAYABLE).area;

            assert.equal(
                actual === null,
                expected.area === null,
                `${answer}: nullness mismatch (preview=${expected.area === null}, actual=${actual === null})`
            );
            assert.equal(record.conflict, expected.conflict);
            assert.equal(record.remainingFraction, expected.fractionOfCity);
            assert.equal(recorded.length, clues.length + 1);

            if (expected.area !== null && actual !== null) {
                for (const point of points) {
                    assert.equal(
                        areaContains(actual, point),
                        areaContains(expected.area, point),
                        `${answer}: containment mismatch at ${JSON.stringify(point)}`
                    );
                }
            }
        }
    })
);

propTest(
    "adding an exclude clue never grows the remaining area and stays inside keep clues",
    { seed: 20261222, maxRuns: 60 },
    property(cluesGen, centerGen, radiusGen, (clues, center, radiusMiles) => {
        const before = searchAreaForClues(clues, PLAYABLE).area;
        const added: Clue = {
            id: "added-exclude",
            label: "Added exclude",
            answer: "exclude",
            enabled: true,
            kind: "radar",
            center,
            radiusMiles,
        };
        const after = searchAreaForClues([...clues, added], PLAYABLE).area;

        assert.ok(
            fractionOrZero(after) <= fractionOrZero(before) + 1e-9,
            `adding exclude grew the area: ${fractionOrZero(before)} -> ${fractionOrZero(after)}`
        );

        if (after !== null) {
            assert.notEqual(before, null);
            const points = probes(center);
            for (const point of points) {
                if (areaContains(after, point)) {
                    assert.equal(
                        areaContains(before!, point),
                        true,
                        `new area escaped the previous area at ${JSON.stringify(point)}`
                    );
                }
            }

            for (const clue of clues) {
                if (!clue.enabled || clue.answer !== "keep") continue;
                const kept = clueArea(clue, PLAYABLE);
                for (const point of points) {
                    if (areaContains(after, point)) {
                        assert.equal(
                            areaContains(kept, point),
                            true,
                            `area escaped keep clue ${clue.id} at ${JSON.stringify(point)}`
                        );
                    }
                }
            }
        }
    })
);

propTest(
    "answer impact description mirrors the conflict outcome",
    { seed: 20261223, maxRuns: 60 },
    property(cluesGen, questionGen, (clues, question) => {
        const preview = previewQuestionOutcomes(question, clues, PLAYABLE);

        for (const answer of ["keep", "exclude"] as const) {
            const outcome = preview[answer];
            const described = describeAnswerImpact(outcome);

            assert.equal(described.conflict, outcome.conflict);
            assert.ok(
                described.impact.trim().length > 0,
                `${answer}: empty impact text`
            );
            assert.ok(
                described.remaining.trim().length > 0,
                `${answer}: empty remaining text`
            );
            assert.ok(
                !/NaN|undefined|Infinity|null/.test(
                    `${described.impact} ${described.remaining}`
                ),
                `${answer}: invalid text ${described.impact} / ${described.remaining}`
            );

            if (outcome.conflict) {
                assert.equal(described.impact, "No possible area remains");
                assert.equal(
                    described.remaining,
                    "Recording would leave no possible area."
                );
            } else {
                assert.ok(
                    /^(100%|>99%|<0\.1%|\d+(\.\d+)?%) of the possible area eliminated$|^Impact unavailable$/.test(
                        described.impact
                    ),
                    `${answer}: unexpected impact wording: ${described.impact}`
                );
                if (outcome.fractionOfCity === null) {
                    assert.equal(described.remaining, "Remaining area unknown");
                } else {
                    assert.ok(
                        /^(100%|>99%|<0\.1%|\d+(\.\d+)?%) of the city remains$/.test(
                            described.remaining
                        ),
                        `${answer}: unexpected remaining wording: ${described.remaining}`
                    );
                }
            }
        }

        const none = describeAnswerImpact(null);
        assert.equal(none.conflict, false);
        assert.ok(none.impact.length > 0 && none.remaining.length > 0);
    })
);
