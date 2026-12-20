import assert from "node:assert/strict";
import test from "node:test";

import { describeAnswerImpact } from "../src/utils/answerImpact.ts";
import type { OutcomePreview } from "../src/utils/questionOutcome.ts";

function outcome(overrides: Partial<OutcomePreview> = {}): OutcomePreview {
    return {
        answer: "keep",
        area: null,
        fractionOfCurrent: 0.75,
        fractionOfCity: 0.25,
        conflict: false,
        ...overrides,
    };
}

test("answer impact preview matches the recorded summary wording", () => {
    assert.deepEqual(describeAnswerImpact(outcome()), {
        conflict: false,
        impact: "25% of the possible area eliminated",
        remaining: "25% of the city remains",
    });
    assert.deepEqual(
        describeAnswerImpact(outcome({ fractionOfCurrent: null })),
        {
            conflict: false,
            impact: "Impact unavailable",
            remaining: "25% of the city remains",
        }
    );
    assert.deepEqual(
        describeAnswerImpact(outcome({ fractionOfCity: null })),
        {
            conflict: false,
            impact: "25% of the possible area eliminated",
            remaining: "Remaining area unknown",
        }
    );
    assert.deepEqual(
        describeAnswerImpact(outcome({
            area: null,
            fractionOfCurrent: 0,
            fractionOfCity: 0,
            conflict: true,
        })),
        {
            conflict: true,
            impact: "No possible area remains",
            remaining: "Recording would leave no possible area.",
        }
    );
    assert.deepEqual(describeAnswerImpact(null), {
        conflict: false,
        impact: "Preview unavailable",
        remaining: "The map isn’t ready yet.",
    });
});
