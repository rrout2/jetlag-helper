import type { Clue } from "./clues.ts";
import type { GameArchive } from "./gameArchives.ts";
import {
    pendingFinalizedQuestion,
    type PendingQuestion,
} from "./pendingQuestions.ts";
import {
    answerAllowedFor,
    parseAnswerLink,
    type AnswerLink,
    type FinalizedQuestion,
} from "./shareLinks.ts";

/**
 * Narrow Seeker-side handling for inbound answer links. Resolution is exact:
 * only an awaiting question with the link's reference in the active game can
 * be reviewed or recorded. Everything else is an explained, map-safe state.
 */

export const ANSWER_REVIEW_MESSAGES = {
    unreadable:
        "This answer link couldn’t be read. Check the message or ask the Hider to send it again.",
    unsupported:
        "This answer link uses a newer version this app can’t read.",
    invalid:
        "This answer link isn’t valid for a question which can be recorded.",
    illegalAnswer:
        "This answer isn’t valid for the referenced question. Nothing was recorded.",
    alreadyRecorded:
        "This answer was already recorded. Reopening the link cannot add or overwrite a clue.",
    retired:
        "This question was replaced by a newer question. Use the newest question link instead.",
    wrongGame:
        "This answer belongs to a different game and can’t be recorded in the active game.",
    unknown:
        "This answer link doesn’t match a question awaiting an answer in the active game.",
    incomplete:
        "This question’s saved details couldn’t be reviewed, so nothing was recorded.",
} as const;

export type AnswerReviewResolution =
    | {
          status: "ready";
          link: AnswerLink;
          pending: PendingQuestion;
          finalized: FinalizedQuestion;
          answer: AnswerLink["answer"];
      }
    | { status: "unreadable" | "unsupported-version" | "invalid"; message: string }
    | { status: "illegal-answer"; message: string }
    | { status: "already-recorded"; message: string; clue: Clue }
    | { status: "retired"; message: string }
    | { status: "wrong-game"; message: string }
    | { status: "unknown"; message: string };

export type ActiveAnswerContext = {
    pendingQuestions: readonly PendingQuestion[];
    clues: readonly Clue[];
    retiredQuestionRefs?: readonly string[];
};

export function isAnswerLinkHash(hash: string): boolean {
    if (typeof hash !== "string" || !hash.startsWith("#")) return false;
    const fragment = hash.slice(1);
    return fragment === "answer" || fragment.startsWith("answer=");
}

function archiveHasReference(
    archives: readonly GameArchive[],
    reference: string
): boolean {
    return archives.some((archive) => {
        const game = archive.game as {
            pendingQuestions?: unknown;
            clues?: unknown;
            retiredQuestionRefs?: unknown;
        };
        const pending = Array.isArray(game.pendingQuestions) &&
            game.pendingQuestions.some(
                (item) =>
                    typeof item === "object" &&
                    item !== null &&
                    (item as { id?: unknown }).id === reference
            );
        const clue = Array.isArray(game.clues) &&
            game.clues.some(
                (item) =>
                    typeof item === "object" &&
                    item !== null &&
                    (item as { reference?: unknown }).reference === reference
            );
        const retired = Array.isArray(game.retiredQuestionRefs) &&
            game.retiredQuestionRefs.includes(reference);
        return pending || clue || retired;
    });
}

export function resolveAnswerReview(
    input: string,
    active: ActiveAnswerContext,
    archives: readonly GameArchive[]
): AnswerReviewResolution {
    const parsed = parseAnswerLink(input);
    if (!parsed.ok) {
        if (parsed.reason === "unreadable") {
            return { status: "unreadable", message: ANSWER_REVIEW_MESSAGES.unreadable };
        }
        if (parsed.reason === "unsupported-version") {
            return {
                status: "unsupported-version",
                message: ANSWER_REVIEW_MESSAGES.unsupported,
            };
        }
        return { status: "invalid", message: ANSWER_REVIEW_MESSAGES.invalid };
    }
    const link = parsed.link;
    const pending = active.pendingQuestions.find(
        (question) => question.id === link.reference
    );
    if (!pending) {
        const clue = active.clues.find(
            (question) => question.reference === link.reference
        );
        if (clue) {
            return {
                status: "already-recorded",
                message: ANSWER_REVIEW_MESSAGES.alreadyRecorded,
                clue,
            };
        }
        if (active.retiredQuestionRefs?.includes(link.reference)) {
            return { status: "retired", message: ANSWER_REVIEW_MESSAGES.retired };
        }
        if (archiveHasReference(archives, link.reference)) {
            return { status: "wrong-game", message: ANSWER_REVIEW_MESSAGES.wrongGame };
        }
        return { status: "unknown", message: ANSWER_REVIEW_MESSAGES.unknown };
    }
    if (!answerAllowedFor(pending.question.kind, link.answer)) {
        return {
            status: "illegal-answer",
            message: ANSWER_REVIEW_MESSAGES.illegalAnswer,
        };
    }
    const finalized = pendingFinalizedQuestion(pending);
    if (!finalized) {
        return { status: "invalid", message: ANSWER_REVIEW_MESSAGES.incomplete };
    }
    return { status: "ready", link, pending, finalized, answer: link.answer };
}
