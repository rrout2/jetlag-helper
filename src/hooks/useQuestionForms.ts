import { useCallback, useState } from "react";
import type { Clue } from "../utils/clues.ts";
import type { ConfiguredQuestion } from "../utils/questionOutcome.ts";
import type { QuestionDraft } from "../utils/questionDraft.ts";
import {
    questionFormsForClue,
    questionFormsForNewQuestion,
    questionFormsForPendingQuestion,
    questionFormsFromDraft,
    resetMatchingForm,
    resetQuestionForms,
    resetQuestionPlacement,
    resetRadarForm,
    resetThermometerForm,
    setMatchingPlacement,
    setRadarPlacement,
    setThermometerPlacement,
    type QuestionFormsState,
    type ThermometerEndpoint,
} from "../utils/questionForms.ts";

/**
 * The live question forms plus the named transitions the panel lifecycle uses.
 * Keeping every reset here means a new question type only has to add its own
 * fields to the state and reset list, not to five copies of a setter sequence.
 */
export function useQuestionForms(initialDraft: QuestionDraft | null) {
    const [forms, setForms] = useState<QuestionFormsState>(
        () => questionFormsFromDraft(initialDraft)
    );

    const patch = useCallback((partial: Partial<QuestionFormsState>) => {
        setForms((current) => ({ ...current, ...partial }));
    }, []);

    const update = useCallback((
        updater: (current: QuestionFormsState) => Partial<QuestionFormsState>
    ) => {
        setForms((current) => ({ ...current, ...updater(current) }));
    }, []);

    const resetAll = useCallback(() => {
        setForms(resetQuestionForms());
    }, []);

    const resetRadar = useCallback(() => {
        setForms((current) => resetRadarForm(current));
    }, []);

    const resetMatching = useCallback(() => {
        setForms((current) => resetMatchingForm(current));
    }, []);

    const resetThermometer = useCallback(() => {
        setForms((current) => resetThermometerForm(current));
    }, []);

    const resetPlacement = useCallback(() => {
        setForms((current) => resetQuestionPlacement(current));
    }, []);

    const setRadarPointPlacement = useCallback((placing: boolean) => {
        setForms((current) => setRadarPlacement(current, placing));
    }, []);

    const setMatchingPointPlacement = useCallback((placing: boolean) => {
        setForms((current) => setMatchingPlacement(current, placing));
    }, []);

    const setThermometerPointPlacement = useCallback(
        (endpoint: ThermometerEndpoint | null) => {
            setForms((current) => setThermometerPlacement(current, endpoint));
        },
        []
    );

    const loadNewQuestion = useCallback((
        kind: Clue["kind"],
        savedDraft: QuestionDraft | null
    ) => {
        setForms((current) => questionFormsForNewQuestion(current, kind, savedDraft));
    }, []);

    const loadClue = useCallback((clue: Clue) => {
        setForms((current) => questionFormsForClue(current, clue));
    }, []);

    const loadPendingQuestion = useCallback((question: ConfiguredQuestion) => {
        setForms((current) => questionFormsForPendingQuestion(current, question));
    }, []);

    return {
        forms,
        patch,
        update,
        resetAll,
        resetRadar,
        resetMatching,
        resetThermometer,
        resetPlacement,
        setRadarPointPlacement,
        setMatchingPointPlacement,
        setThermometerPointPlacement,
        loadNewQuestion,
        loadClue,
        loadPendingQuestion,
    };
}
