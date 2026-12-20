import type { ConfiguredQuestion } from "./questionOutcome.ts";

/**
 * Resolve the configured question and the one ready question for the open
 * question panel. `panelQuestion` exists while a form can still be adjusted;
 * `readyQuestion` exists only when its inputs are finalized and previewable,
 * so share and replace share one readiness rule instead of separate copies.
 */
export type ExchangeQuestionInputs = {
    panelView: string | null;
    radarQuestion: ConfiguredQuestion | null;
    radarReady: boolean;
    matchingQuestion: ConfiguredQuestion | null;
    matchingReady: boolean;
    thermometer: ConfiguredQuestion | null;
    thermometerReady: boolean;
};

export type ExchangeQuestions = {
    panelQuestion: ConfiguredQuestion | null;
    readyQuestion: ConfiguredQuestion | null;
};

/** The exchange focus surfaces that can target one pending question. */
export type PendingFocusRef =
    | { kind: "pending-detail"; id: string }
    | { kind: "correction"; targetId: string };

/** The pending question id a focused exchange surface refers to. */
export function pendingFocusTargetId(focus: PendingFocusRef | null): string | null {
    return focus?.kind === "pending-detail"
        ? focus.id
        : focus?.kind === "correction"
            ? focus.targetId
            : null;
}

export function focusTargetsPending(
    focus: PendingFocusRef | null,
    id: string
): boolean {
    return pendingFocusTargetId(focus) === id;
}

export function resolveExchangeQuestions({
    panelView,
    radarQuestion,
    radarReady,
    matchingQuestion,
    matchingReady,
    thermometer,
    thermometerReady,
}: ExchangeQuestionInputs): ExchangeQuestions {
    if (panelView === "radar") {
        return {
            panelQuestion: radarQuestion,
            readyQuestion: radarQuestion !== null && radarReady ? radarQuestion : null,
        };
    }
    if (panelView === "matching") {
        return {
            panelQuestion: matchingQuestion,
            readyQuestion:
                matchingQuestion !== null && matchingReady ? matchingQuestion : null,
        };
    }
    if (panelView === "thermometer") {
        return {
            panelQuestion: thermometer,
            readyQuestion: thermometer !== null && thermometerReady ? thermometer : null,
        };
    }
    return { panelQuestion: null, readyQuestion: null };
}
