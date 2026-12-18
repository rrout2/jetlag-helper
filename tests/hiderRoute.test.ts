import assert from "node:assert/strict";
import test from "node:test";

import { buildQuestionLink, buildAnswerLink } from "../src/utils/shareLinks.ts";
import { parseAppRoute } from "../src/utils/hiderRoute.ts";

const RADAR = {
    reference: "question-route-radar",
    question: {
        kind: "radar" as const,
        center: { longitude: -122.43, latitude: 37.76 },
        radiusMiles: 1.5,
    },
};

test("a valid question link opens the Hider question route", () => {
    const link = buildQuestionLink(RADAR, { baseUrl: "/jetlag-helper/" });
    const hash = new URL(link, "http://jetlag.localhost").hash;
    const route = parseAppRoute(hash);
    assert.equal(route.kind, "hider-question");
    if (route.kind !== "hider-question") return;
    assert.deepEqual(route.link, { type: "question", ...RADAR });
    assert.equal(route.routeKey, hash);
});

test("recognized malformed question routes are recoverable Hider errors", () => {
    for (const hash of [
        "#question",
        "#question=",
        "#question=not-base64!",
        "#question=eyJ2ZXJzaW9uIjo5OTksInJlZmVyZW5jZSI6IngifQ",
        "#question=eyJiYWQiOnRydWV9",
    ]) {
        const route = parseAppRoute(hash);
        assert.equal(route.kind, "hider-unreadable-question", hash);
    }
});

test("answer links and unrelated hashes stay on the existing Seeker app route", () => {
    const answerLink = buildAnswerLink(
        { reference: "ref-1", answer: "keep" },
        { baseUrl: "/jetlag-helper/" }
    );
    const answerHash = new URL(answerLink, "http://jetlag.localhost").hash;
    for (const hash of ["", "#", "#answer=whatever", answerHash, "#section", "#question-other=x"]) {
        assert.equal(parseAppRoute(hash).kind, "seeker", hash);
    }
});

test("only question-route hashes are recognized as Hider routes", () => {
    assert.equal(parseAppRoute("#question=abc#extra").kind, "hider-unreadable-question");
});
