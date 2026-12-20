import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";

import type { Area, Clue } from "../utils/clues";
import type { PendingQuestion } from "../utils/pendingQuestions";
import {
    recordQuestionAnswer,
    undoQuestionAnswer,
    type AnswerRecord,
    type ConfiguredQuestion,
    type QuestionAnswer,
} from "../utils/questionOutcome";

const ANSWER_SUMMARY_MS = 12_000;

type AnswerOutcomeInput = {
    clues: Clue[];
    setClues: Dispatch<SetStateAction<Clue[]>>;
    playableArea: Area | null;
    restorePending: (pending: PendingQuestion) => void;
};

/**
 * Own the transient answer result and its Undo action. Recording either a new
 * answer or an awaiting/reviewed answer shares this one summary lifetime, so a
 * pending question restored by Undo keeps its original identity.
 */
export function useAnswerOutcome({
    clues,
    setClues,
    playableArea,
    restorePending,
}: AnswerOutcomeInput) {
    const [answerSummary, setAnswerSummary] = useState<AnswerRecord | null>(null);
    // Set only when the summary came from a pending question, so Undo also
    // puts that question back into the queue.
    const [undoRestoresPending, setUndoRestoresPending] =
        useState<PendingQuestion | null>(null);

    useEffect(() => {
        if (!answerSummary) return;
        const timer = window.setTimeout(() => {
            setAnswerSummary(null);
            setUndoRestoresPending(null);
        }, ANSWER_SUMMARY_MS);
        return () => window.clearTimeout(timer);
    }, [answerSummary]);

    const recordNewAnswer = useCallback((
        question: ConfiguredQuestion,
        answer: QuestionAnswer
    ): AnswerRecord | null => {
        if (!playableArea) return null;
        const { clues: next, record } = recordQuestionAnswer(
            question,
            clues,
            playableArea,
            answer
        );
        setClues(next);
        setAnswerSummary(record);
        setUndoRestoresPending(null);
        return record;
    }, [clues, playableArea, setClues]);

    /** Show an already-persisted answer, optionally restoring a pending question on Undo. */
    const showRecordedAnswer = useCallback((
        nextClues: Clue[],
        record: AnswerRecord,
        answeredPending: PendingQuestion | null
    ) => {
        setClues(nextClues);
        setAnswerSummary(record);
        setUndoRestoresPending(answeredPending);
    }, [setClues]);

    const undoAnswer = useCallback(() => {
        if (!answerSummary) return;
        setClues((current) => undoQuestionAnswer(current, answerSummary));
        if (undoRestoresPending) restorePending(undoRestoresPending);
        setAnswerSummary(null);
        setUndoRestoresPending(null);
    }, [answerSummary, undoRestoresPending, restorePending, setClues]);

    const resetAnswer = useCallback(() => {
        setAnswerSummary(null);
        setUndoRestoresPending(null);
    }, []);

    return {
        answerSummary,
        recordNewAnswer,
        showRecordedAnswer,
        undoAnswer,
        resetAnswer,
    };
}
