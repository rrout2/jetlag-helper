import { useCallback, useState } from "react";

import {
    restorePendingQuestion,
    type PendingQuestion,
} from "../utils/pendingQuestions";
import type { QuestionKind } from "../utils/questionLabels";
import { createQuestionReference } from "../utils/shareLinks";
import { focusTargetsPending } from "../utils/seekerExchange";

/**
 * The Seeker's question exchange state in one boundary:
 * - `pendingQuestions` / `retiredQuestionRefs` are game data (persisted with clues);
 * - `focus` is the one awaiting-question surface in use (a pending detail or a
 *   correction draft), so their nullable flags cannot drift apart;
 * - `review` is an explicit overlay for an answer link. When it opens over a
 *   correction, the correction stays in `focus` suspended underneath it;
 * - `panelNotice` carries a transient notice for the active question panel.
 *
 * The exchange never owns map geometry or the Ask form; it only exposes the
 * stable reference reserved for the next finalized question.
 */
export type PendingDetailFocus = {
    kind: "pending-detail";
    id: string;
    /** `saved` keeps the detail embedded after share/replace; `opened` is list selection. */
    placement: "saved" | "opened";
    replacementNotice: string | null;
};

export type PendingCorrectionFocus = {
    kind: "correction";
    targetId: string;
    questionKind: QuestionKind;
    nextReference: string;
    error: string | null;
};

export type ExchangeFocus = PendingDetailFocus | PendingCorrectionFocus;

export type AnswerReviewSession = {
    input: string;
    recordError: string | null;
};

export type DiscardedPendingFocus = "correction" | "detail" | null;

export type SeekerExchangeState = {
    pendingQuestions: PendingQuestion[];
    retiredQuestionRefs: string[];
    activeQuestionRef: string;
    focus: ExchangeFocus | null;
    review: AnswerReviewSession | null;
    panelNotice: string | null;
};

function initialState(): SeekerExchangeState {
    return {
        pendingQuestions: [],
        retiredQuestionRefs: [],
        activeQuestionRef: createQuestionReference(),
        focus: null,
        review: null,
        panelNotice: null,
    };
}

export function useSeekerExchange() {
    const [state, setState] = useState<SeekerExchangeState>(initialState);
    const focusDetail = state.focus?.kind === "pending-detail" ? state.focus : null;
    const correction = state.focus?.kind === "correction" ? state.focus : null;

    const updatePending = useCallback(
        (updater: (current: PendingQuestion[]) => PendingQuestion[]) => {
            setState((current) => ({
                ...current,
                pendingQuestions: updater(current.pendingQuestions),
            }));
        },
        []
    );

    const setPendingAndRetired = useCallback(
        (pendingQuestions: PendingQuestion[], retiredQuestionRefs?: string[]) => {
            setState((current) => ({
                ...current,
                pendingQuestions: [...pendingQuestions],
                ...(retiredQuestionRefs === undefined
                    ? {}
                    : { retiredQuestionRefs: [...retiredQuestionRefs] }),
            }));
        },
        []
    );

    const restoreQueue = useCallback(
        (pendingQuestions: PendingQuestion[], retiredQuestionRefs: string[]) => {
            setState((current) => ({
                ...current,
                pendingQuestions,
                retiredQuestionRefs,
            }));
        },
        []
    );

    const restorePending = useCallback((pending: PendingQuestion) => {
        setState((current) => ({
            ...current,
            pendingQuestions: restorePendingQuestion(current.pendingQuestions, pending),
        }));
    }, []);

    const showSavedPending = useCallback((id: string, replacementNotice: string | null) => {
        setState((current) => ({
            ...current,
            focus: {
                kind: "pending-detail",
                id,
                placement: "saved",
                replacementNotice,
            },
            panelNotice: null,
        }));
    }, []);

    const openPendingDetail = useCallback((id: string) => {
        setState((current) => ({
            ...current,
            focus: {
                kind: "pending-detail",
                id,
                placement: "opened",
                replacementNotice: null,
            },
            panelNotice: null,
        }));
    }, []);

    const clearPendingDetail = useCallback(() => {
        setState((current) =>
            current.focus?.kind === "pending-detail"
                ? { ...current, focus: null }
                : current
        );
    }, []);

    const startCorrection = useCallback((
        targetId: string,
        questionKind: QuestionKind,
        nextReference: string
    ) => {
        setState((current) => ({
            ...current,
            focus: {
                kind: "correction",
                targetId,
                questionKind,
                nextReference,
                error: null,
            },
            panelNotice: null,
        }));
    }, []);

    const setCorrectionError = useCallback((error: string | null) => {
        setState((current) =>
            current.focus?.kind === "correction"
                ? { ...current, focus: { ...current.focus, error } }
                : current
        );
    }, []);

    /**
     * End a correction and optionally restore the original pending detail when
     * it is still awaiting. A replacement instead passes its new saved detail.
     */
    const finishCorrection = useCallback((restoredPendingId: string | null) => {
        setState((current) => ({
            ...current,
            focus: restoredPendingId === null
                ? null
                : {
                      kind: "pending-detail",
                      id: restoredPendingId,
                      placement: "saved",
                      replacementNotice: null,
                  },
        }));
    }, []);

    const showReplacement = useCallback((id: string, notice: string) => {
        setState((current) => ({
            ...current,
            focus: {
                kind: "pending-detail",
                id,
                placement: "saved",
                replacementNotice: notice,
            },
            panelNotice: null,
        }));
    }, []);

    const beginNextQuestion = useCallback(() => {
        setState((current) => ({
            ...current,
            activeQuestionRef: createQuestionReference(),
            focus: null,
            panelNotice: null,
        }));
    }, []);

    const openReview = useCallback((input: string) => {
        setState((current) => ({
            ...current,
            review: { input, recordError: null },
            // A correction is suspended under review; other detail is dismissed.
            focus: current.focus?.kind === "correction" ? current.focus : null,
        }));
    }, []);

    const setReviewError = useCallback((recordError: string | null) => {
        setState((current) =>
            current.review === null
                ? current
                : { ...current, review: { ...current.review, recordError } }
        );
    }, []);

    const dismissReview = useCallback(() => {
        setState((current) => ({ ...current, review: null }));
    }, []);

    const completeReview = useCallback((answeredPendingId: string) => {
        setState((current) => ({
            ...current,
            review: null,
            focus:
                current.focus?.kind === "pending-detail" &&
                current.focus.id === answeredPendingId
                    ? null
                    : current.focus,
        }));
    }, []);

    const answerPendingState = useCallback((id: string, pending: PendingQuestion[]) => {
        setState((current) => {
            let focus = current.focus;
            if (focus?.kind === "pending-detail" && focus.id === id) focus = null;
            else if (focus?.kind === "correction" && focus.targetId === id) focus = null;
            return { ...current, pendingQuestions: pending, focus, panelNotice: null };
        });
    }, []);

    /**
     * Remove a pending question and clear focus if it was the focused surface.
     * Returns which focused surface was dismissed so the caller can reset its
     * borrowed form or close the detail panel without re-deriving the target id.
     */
    const discardPending = useCallback((id: string): DiscardedPendingFocus => {
        const clearedFocus = focusTargetsPending(state.focus, id) ? state.focus : null;
        setState((current) => ({
            ...current,
            pendingQuestions: current.pendingQuestions.filter(
                (question) => question.id !== id
            ),
            ...(focusTargetsPending(current.focus, id) ? { focus: null } : {}),
        }));
        if (clearedFocus === null) return null;
        return clearedFocus.kind === "correction" ? "correction" : "detail";
    }, [state.focus]);

    const clearFocusAndNotices = useCallback(() => {
        setState((current) => ({ ...current, focus: null, panelNotice: null }));
    }, []);

    const setPanelNotice = useCallback((panelNotice: string | null) => {
        setState((current) => ({ ...current, panelNotice }));
    }, []);

    const resetTransient = useCallback(() => {
        setState((current) => ({
            ...current,
            focus: null,
            review: null,
            panelNotice: null,
        }));
    }, []);

    const resetForNewGame = useCallback(() => {
        setState((current) => ({
            ...current,
            pendingQuestions: [],
            retiredQuestionRefs: [],
            focus: null,
            review: null,
            panelNotice: null,
        }));
    }, []);

    return {
        pendingQuestions: state.pendingQuestions,
        retiredQuestionRefs: state.retiredQuestionRefs,
        activeQuestionRef: state.activeQuestionRef,
        focus: state.focus,
        pendingDetail: focusDetail,
        correction,
        reviewInput: state.review?.input ?? null,
        reviewError: state.review?.recordError ?? null,
        panelNotice: state.panelNotice,
        updatePending,
        setPendingAndRetired,
        restoreQueue,
        restorePending,
        showSavedPending,
        openPendingDetail,
        clearPendingDetail,
        startCorrection,
        setCorrectionError,
        finishCorrection,
        showReplacement,
        beginNextQuestion,
        openReview,
        setReviewError,
        dismissReview,
        completeReview,
        answerPendingState,
        discardPending,
        clearFocusAndNotices,
        setPanelNotice,
        resetTransient,
        resetForNewGame,
    };
}
