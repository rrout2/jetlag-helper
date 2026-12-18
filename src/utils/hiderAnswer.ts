import type { ConfirmedAnswer } from "./shareLinks.ts";
import type { QuestionAnswer } from "./questionOutcome.ts";

/**
 * The Hider's answer approval state for one exact question.
 *
 * Selecting an option never confirms it. Confirm answer approves only the
 * displayed choice under this question's reference. Choosing a different
 * option invalidates the approval until the revision is explicitly confirmed;
 * map, pin and suggestion updates never touch this state and therefore can
 * never silently replace a confirmed answer.
 */
export type HiderAnswerState = {
    selected: QuestionAnswer | null;
    confirmed: ConfirmedAnswer | null;
};

export function createHiderAnswerState(): HiderAnswerState {
    return { selected: null, confirmed: null };
}

export function selectHiderAnswer(
    state: HiderAnswerState,
    answer: QuestionAnswer
): HiderAnswerState {
    if (state.selected === answer) return state;
    return { selected: answer, confirmed: null };
}

export function confirmHiderAnswer(
    state: HiderAnswerState,
    reference: string
): HiderAnswerState {
    if (state.selected === null) return state;
    if (
        state.confirmed?.reference === reference &&
        state.confirmed.answer === state.selected
    ) {
        return state;
    }
    return {
        ...state,
        confirmed: { reference, answer: state.selected },
    };
}

/** The Confirmed answer only when it matches both the route and displayed choice. */
export function hiderAnswerApproval(
    state: HiderAnswerState,
    reference: string
): ConfirmedAnswer | null {
    const confirmed = state.confirmed;
    if (
        confirmed === null ||
        confirmed.reference !== reference ||
        confirmed.answer !== state.selected
    ) {
        return null;
    }
    return confirmed;
}
