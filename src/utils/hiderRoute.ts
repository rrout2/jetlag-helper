import { parseQuestionLink, type QuestionLink } from "./shareLinks.ts";

/**
 * Root-level route selection for links opened in the deployed app.
 *
 * A recognized `#question` fragment is always handled by the Hider route,
 * including malformed, unsupported and invalid payloads, so an unreadable
 * question link never mounts the Seeker app or touches its saved game.
 * Answer links and ordinary hashes stay on the existing Seeker app route.
 */
export type AppRoute =
    | { kind: "hider-question"; link: QuestionLink; routeKey: string }
    | { kind: "hider-unreadable-question" }
    | { kind: "seeker" };

const QUESTION_FRAGMENT_KEY = "question";

function fragmentOfHash(hash: string): string {
    const trimmed = typeof hash === "string" ? hash.trim() : "";
    return trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
}

function fragmentKey(fragment: string): string {
    const equalsIndex = fragment.indexOf("=");
    return equalsIndex === -1 ? fragment : fragment.slice(0, equalsIndex);
}

export function parseAppRoute(hash: string): AppRoute {
    const trimmed = typeof hash === "string" ? hash.trim() : "";
    const fragment = fragmentOfHash(trimmed);
    if (fragmentKey(fragment) !== QUESTION_FRAGMENT_KEY) return { kind: "seeker" };

    const parsed = parseQuestionLink(trimmed);
    if (!parsed.ok) return { kind: "hider-unreadable-question" };
    return { kind: "hider-question", link: parsed.link, routeKey: trimmed };
}
