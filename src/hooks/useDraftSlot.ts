import { useCallback, useRef, useState } from "react";
import {
    clearQuestionDraft,
    loadQuestionDraft,
    sameQuestionDraft,
    saveQuestionDraft,
    type QuestionDraft,
} from "../utils/questionDraft.ts";
import type { QuestionKind } from "../utils/questionLabels.ts";

/**
 * The single persisted draft slot.
 *
 * Forms stay in React state; this hook owns the one storage key and the rule
 * that a form may only clear a draft of its own kind. A radar form becoming
 * empty must never erase a half-configured Matching question that is waiting
 * for the seeker to come back.
 */
export function useDraftSlot(initialDraft: QuestionDraft | null) {
    const [draft, setDraft] = useState<QuestionDraft | null>(initialDraft);
    const latest = useRef<QuestionDraft | null>(initialDraft);

    const adopt = useCallback((next: QuestionDraft | null) => {
        latest.current = next;
        setDraft(next);
    }, []);

    const clear = useCallback(() => {
        clearQuestionDraft();
        adopt(null);
    }, [adopt]);

    const sync = useCallback((next: QuestionDraft | null, kind: QuestionKind) => {
        if (sameQuestionDraft(latest.current, next)) return;
        if (next) {
            saveQuestionDraft(next);
            adopt(next);
            return;
        }
        if (latest.current?.kind !== kind) return;
        clearQuestionDraft();
        adopt(null);
    }, [adopt]);

    const reload = useCallback(() => {
        adopt(loadQuestionDraft());
    }, [adopt]);

    return { draft, adopt, clear, sync, reload };
}
