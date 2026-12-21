import type { PendingQuestion } from "./pendingQuestions.ts";
import { pendingQuestionTitle } from "./pendingQuestions.ts";
import type { QuestionKind } from "./questionLabels.ts";
import type { ConfiguredQuestion } from "./questionOutcome.ts";

export type PanelView =
    | "ask"
    | "radar"
    | "clues"
    | "settings"
    | "matching"
    | "thermometer"
    | "pending"
    | "answer-review";

export type QuestionPanelView = "radar" | "matching" | "thermometer";

export const PANEL_TITLES: Record<
    Exclude<PanelView, "clues" | "pending" | "answer-review">,
    { kicker: string; title: string }
> = {
    ask: { kicker: "Ask", title: "New question" },
    radar: { kicker: "Ask · Radar", title: "Center & radius" },
    matching: { kicker: "Ask · Matching", title: "Landmark" },
    thermometer: { kicker: "Ask · Thermometer", title: "Walk distance" },
    settings: { kicker: "Map", title: "Settings" },
};

export function isQuestionPanelView(view: PanelView | null): view is QuestionPanelView {
    return view === "radar" || view === "matching" || view === "thermometer";
}

/** The key replaces the shell exit only for ordinary, geometry-safe Ask surfaces. */
export function floatingControl({ panelView, geometrySafe, placementActive, showingPendingDetail }: {
    panelView: PanelView | null;
    geometrySafe: boolean;
    placementActive: boolean;
    showingPendingDetail: boolean;
}): "ask" | "close" | null {
    if (placementActive || showingPendingDetail || panelView === "pending" || panelView === "answer-review") return null;
    if (panelView === null || panelView === "clues" || panelView === "settings") return "ask";
    return geometrySafe ? "close" : null;
}

export type SeekerPanelMeta = {
    kicker: string;
    title: string;
};

export type CorrectionPanelProps = {
    correctingPending: boolean;
    replaceError: string | null;
    onReplacePending: () => void;
    onCancelCorrection: () => void;
};

type PendingCorrectionFocus = {
    questionKind: QuestionKind;
    error: string | null;
};

type CorrectionPanelPropsInput = {
    kind: QuestionPanelView;
    correction: PendingCorrectionFocus | null;
    readyQuestion: ConfiguredQuestion | null;
    onReplace: (
        kind: QuestionKind,
        question: ConfiguredQuestion | null
    ) => void;
    onCancel: () => void;
};

/**
 * Shared correction wiring for every question panel: only the panel matching
 * the correction's question kind sees its error and Replace handler.
 */
export function correctionPanelProps({
    kind,
    correction,
    readyQuestion,
    onReplace,
    onCancel,
}: CorrectionPanelPropsInput): CorrectionPanelProps {
    const correctingPending = correction?.questionKind === kind;
    return {
        correctingPending,
        replaceError: correctingPending ? correction.error : null,
        onReplacePending: () => onReplace(kind, readyQuestion),
        onCancelCorrection: onCancel,
    };
}

type SeekerPanelMetaInput = {
    panelView: PanelView | null;
    answerReviewReady: boolean;
    showingPendingDetail: boolean;
    viewedPending: PendingQuestion | null;
    pendingCount: number;
    clueCount: number;
    matchingIsDistrict: boolean;
};

/** Header copy for whichever Seeker surface currently owns the panel. */
export function seekerPanelMeta({
    panelView,
    answerReviewReady,
    showingPendingDetail,
    viewedPending,
    pendingCount,
    clueCount,
    matchingIsDistrict,
}: SeekerPanelMetaInput): SeekerPanelMeta | null {
    if (panelView === null) return null;
    if (panelView === "answer-review") {
        return {
            kicker: "Answer link",
            title: answerReviewReady ? "Review answer" : "Can’t record answer",
        };
    }
    if (showingPendingDetail && viewedPending) {
        return {
            kicker: "Awaiting answer",
            title: pendingQuestionTitle(viewedPending.question),
        };
    }
    if (panelView === "clues") {
        const clueLabel = `${clueCount} ${clueCount === 1 ? "clue" : "clues"}`;
        return {
            kicker: pendingCount > 0
                ? `${pendingCount} awaiting · ${clueLabel}`
                : clueLabel,
            title: "Clue log",
        };
    }
    if (panelView === "pending") {
        return {
            kicker: "Awaiting answer",
            title: viewedPending ? pendingQuestionTitle(viewedPending.question) : "Question",
        };
    }
    if (panelView === "matching") {
        return {
            kicker: "Ask · Matching",
            title: matchingIsDistrict ? "District" : "Landmark",
        };
    }
    return PANEL_TITLES[panelView];
}
