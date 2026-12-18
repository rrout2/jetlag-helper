import assert from "node:assert/strict";
import test from "node:test";

import { MapStatus } from "../src/consts/mapLayers.ts";
import {
    createPendingQuestion,
} from "../src/utils/pendingQuestions.ts";
import type { ConfiguredQuestion } from "../src/utils/questionOutcome.ts";
import {
    buildAnswerMessage,
    buildQuestionMessage,
    describeQuestion,
} from "../src/utils/shareMessages.ts";
import {
    DEFAULT_SHARE_BASE_URL,
    SHARE_LINK_VERSION,
    UNREADABLE_QUESTION_LINK_MESSAGE,
    answerAllowedFor,
    buildAnswerLink,
    buildQuestionLink,
    createQuestionReference,
    isQuestionReference,
    matchingQuestionContent,
    parseAnswerLink,
    parseQuestionLink,
    parseShareLink,
    type FinalizedQuestion,
    type QuestionContent,
} from "../src/utils/shareLinks.ts";

const BASE_URL = "https://example.test/jetlag-helper/";
const CENTER = { longitude: -122.4194, latitude: 37.7749 };
const START = { longitude: -122.41, latitude: 37.78 };
const FINISH = { longitude: -122.45, latitude: 37.76 };

function linkFor(type: "question" | "answer", payload: unknown): string {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    return `${BASE_URL}#${type}=${encoded}`;
}

function payloadFrom(link: string, type: "question" | "answer"): Record<string, unknown> {
    const url = new URL(link, "https://example.test");
    assert.equal(url.search, "");
    const fragment = url.hash.slice(1);
    assert.equal(fragment.startsWith(`${type}=`), true);
    const encoded = fragment.slice(type.length + 1);
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
}

function radarQuestion(): FinalizedQuestion {
    return {
        reference: "question-ref-1",
        question: {
            kind: "radar",
            center: CENTER,
            radiusMiles: 1.5,
        },
    };
}

function withBrowserLocation(
    location: { protocol: string; origin: string },
    run: () => void
): void {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: { location },
    });
    try {
        run();
    } finally {
        if (previous) {
            Object.defineProperty(globalThis, "window", previous);
        } else {
            Reflect.deleteProperty(globalThis, "window");
        }
    }
}

function matchingQuestion(): FinalizedQuestion {
    return {
        reference: "question-ref-2",
        question: {
            kind: "matching",
            category: MapStatus.HOSPITALS,
            selection: {
                type: "landmark",
                id: "landmark:6:-122.4194:37.7749",
                name: "General Hospital",
            },
            revision: "hospitals-2026-12-13",
        },
    };
}

function thermometerQuestion(): FinalizedQuestion {
    return {
        reference: "question-ref-3",
        question: {
            kind: "thermometer",
            start: START,
            finish: FINISH,
        },
    };
}

test("references are stable, opaque, and reusable as pending question ids", () => {
    const first = createQuestionReference();
    const second = createQuestionReference();
    assert.notEqual(first, second);
    assert.equal(isQuestionReference(first), true);
    assert.equal(isQuestionReference(second), true);

    const unchanged = first;
    assert.equal(first, unchanged);

    const pending = createPendingQuestion(
        { kind: "radar", center: CENTER, radiusMiles: 1 } as ConfiguredQuestion
    );
    assert.equal(isQuestionReference(pending.id), true);
    assert.equal(isQuestionReference(""), false);
    assert.equal(isQuestionReference("   "), false);
    assert.equal(isQuestionReference("has space"), false);
    assert.equal(isQuestionReference(12), false);
});

test("question links round-trip every supported type under a subpath base URL", () => {
    const cases: FinalizedQuestion[] = [
        radarQuestion(),
        matchingQuestion(),
        {
            reference: "district-ref",
            question: {
                kind: "matching",
                category: MapStatus.SUPERVISOR_DISTRICTS,
                selection: {
                    type: "district",
                    id: "district-9",
                    name: "District 9",
                },
                revision: null,
            },
        },
        thermometerQuestion(),
    ];

    for (const finalized of cases) {
        const link = buildQuestionLink(finalized, { baseUrl: BASE_URL });
        assert.equal(link.startsWith(`${BASE_URL}#question=`), true);
        assert.equal(link, buildQuestionLink(finalized, { baseUrl: BASE_URL }));

        const shared = parseShareLink(link);
        assert.equal(shared.ok, true);
        if (!shared.ok) continue;
        assert.equal(shared.link.type, "question");
        assert.deepEqual(shared.link, { type: "question", ...finalized });

        const parsed = parseQuestionLink(link);
        assert.equal(parsed.ok, true);
        if (!parsed.ok) continue;
        assert.deepEqual(parsed.link, { type: "question", ...finalized });
    }
});

test("links use the deployed base URL and normalize a missing trailing slash", () => {
    const withSlash = buildQuestionLink(radarQuestion(), { baseUrl: "/jetlag-helper/" });
    const withoutSlash = buildQuestionLink(radarQuestion(), { baseUrl: "/jetlag-helper" });
    assert.equal(withSlash, withoutSlash);
    assert.equal(withSlash.startsWith(`${DEFAULT_SHARE_BASE_URL}#question=`), true);
    assert.equal(parseQuestionLink(withSlash).ok, true);

    const defaulted = buildQuestionLink(radarQuestion());
    assert.equal(defaulted.startsWith(`${DEFAULT_SHARE_BASE_URL}#question=`), true);
});

test("default browser links and messages resolve the deployed subpath against the app origin", () => {
    for (const origin of ["https://seeker.example", "http://127.0.0.1:5190"]) {
        const protocol = new URL(origin).protocol;
        withBrowserLocation({ protocol, origin }, () => {
            const questionLink = buildQuestionLink(radarQuestion());
            assert.equal(questionLink.startsWith(`${origin}/jetlag-helper/#question=`), true);
            assert.equal(parseQuestionLink(questionLink).ok, true);

            const answerLink = buildAnswerLink({
                reference: "answer-ref",
                answer: "keep",
            });
            assert.equal(answerLink.startsWith(`${origin}/jetlag-helper/#answer=`), true);
            assert.deepEqual(parseAnswerLink(answerLink), {
                ok: true,
                link: { type: "answer", reference: "answer-ref", answer: "keep" },
            });

            const questionMessage = buildQuestionMessage(radarQuestion());
            assert.equal(
                questionMessage.includes(`Open in Jet Lag Helper: ${questionLink}`),
                true
            );
            const answerMessage = buildAnswerMessage(radarQuestion(), "keep");
            const messageAnswerLink = buildAnswerLink({
                reference: radarQuestion().reference,
                answer: "keep",
            });
            assert.equal(
                answerMessage.includes(`Open in Jet Lag Helper: ${messageAnswerLink}`),
                true
            );

            const explicitRelative = buildQuestionLink(radarQuestion(), {
                baseUrl: "/custom-app/",
            });
            assert.equal(explicitRelative.startsWith("/custom-app/#question="), true);
            const explicitAbsolute = buildAnswerLink(
                { reference: "answer-ref", answer: "exclude" },
                { baseUrl: "https://other.test/app" }
            );
            assert.equal(explicitAbsolute.startsWith("https://other.test/app/#answer="), true);
        });
    }

    const relativeFallback = buildQuestionLink(radarQuestion());
    assert.equal(relativeFallback.startsWith(`${DEFAULT_SHARE_BASE_URL}#question=`), true);
});

test("answer links carry only the shared reference and confirmed answer", () => {
    const reference = createQuestionReference();
    const link = buildAnswerLink(
        { reference, answer: "exclude" },
        { baseUrl: BASE_URL }
    );
    assert.equal(link.startsWith(`${BASE_URL}#answer=`), true);
    assert.deepEqual(payloadFrom(link, "answer"), {
        version: SHARE_LINK_VERSION,
        reference,
        answer: "exclude",
    });

    const parsed = parseShareLink(link);
    assert.deepEqual(parsed, {
        ok: true,
        link: { type: "answer", reference, answer: "exclude" },
    });
    assert.deepEqual(parseAnswerLink(link), {
        ok: true,
        link: { type: "answer", reference, answer: "exclude" },
    });
    assert.equal(parseQuestionLink(link).ok, false);
});

test("Matching content keeps the exact override and nullable revision without live location", () => {
    const metadata = {
        category: MapStatus.LIBRARIES,
        sourceKey: "landmark:8:-122.44:37.75",
        label: "Chinatown Library",
        anchor: { longitude: -122.4001, latitude: 37.7999 },
    };
    const known = matchingQuestionContent(metadata, "libraries-r3");
    assert.deepEqual(known, {
        kind: "matching",
        category: MapStatus.LIBRARIES,
        selection: {
            type: "landmark",
            id: "landmark:8:-122.44:37.75",
            name: "Chinatown Library",
        },
        revision: "libraries-r3",
    });

    const unknown = matchingQuestionContent(metadata, null);
    assert.equal(unknown.revision, null);
    const finalized: FinalizedQuestion = {
        reference: "matching-ref",
        question: unknown,
    };
    const link = buildQuestionLink(finalized, { baseUrl: BASE_URL });
    const payload = payloadFrom(link, "question");
    assert.equal(Object.hasOwn(payload, "revision"), false);
    assert.equal(JSON.stringify(payload).includes("-122.4001"), false);
    assert.equal(JSON.stringify(payload).includes("anchor"), false);

    const parsed = parseQuestionLink(link);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.link.question.kind, "matching");
    if (parsed.link.question.kind !== "matching") return;
    assert.equal(parsed.link.question.revision, null);
    assert.equal(parsed.link.question.selection.id, metadata.sourceKey);
    assert.equal(parsed.link.question.selection.name, metadata.label);

    const district = matchingQuestionContent(
        {
            category: MapStatus.SUPERVISOR_DISTRICTS,
            sourceKey: "district-9",
            label: "District 9",
        },
        null
    );
    assert.equal(district.selection.type, "district");
});

test("question payloads and messages exclude private and non-shareable fields", () => {
    const leakyRadar = {
        reference: "radar-ref",
        question: {
            kind: "radar",
            center: CENTER,
            radiusMiles: 1,
            liveLocation: { longitude: -122.5, latitude: 37.8 },
            label: "Discarded draft label",
        },
        anchor: { longitude: -122.5555, latitude: 37.8888 },
    } as unknown as FinalizedQuestion;
    const radarLink = buildQuestionLink(leakyRadar, { baseUrl: BASE_URL });
    const radarPayload = payloadFrom(radarLink, "question");
    assert.deepEqual(radarPayload, {
        version: SHARE_LINK_VERSION,
        reference: "radar-ref",
        kind: "radar",
        center: CENTER,
        radiusMiles: 1,
    });
    assert.equal(radarLink.includes("Discarded"), false);
    assert.equal(radarLink.includes("-122.5"), false);

    const leakyThermometer = {
        reference: "thermo-ref",
        question: {
            kind: "thermometer",
            start: START,
            finish: FINISH,
            target: 2,
            targetMiles: 2,
            hiderLocation: { longitude: -122.4777, latitude: 37.7777 },
        },
    } as unknown as FinalizedQuestion;
    const thermoLink = buildQuestionLink(leakyThermometer, { baseUrl: BASE_URL });
    assert.deepEqual(payloadFrom(thermoLink, "question"), {
        version: SHARE_LINK_VERSION,
        reference: "thermo-ref",
        kind: "thermometer",
        start: START,
        finish: FINISH,
    });
    const thermoMessage = buildQuestionMessage(leakyThermometer, { baseUrl: BASE_URL });
    assert.equal(thermoMessage.includes("2 mi"), false);
    assert.equal(thermoMessage.includes("target"), false);
    assert.equal(thermoMessage.includes("-122.4777"), false);

    const leakyMatching = {
        reference: "matching-ref",
        question: {
            kind: "matching",
            category: MapStatus.HOSPITALS,
            selection: {
                type: "landmark",
                id: "landmark:6:-122.4194:37.7749",
                name: "General Hospital",
            },
            revision: null,
            anchor: { longitude: -122.4001, latitude: 37.7999 },
            hiderMatch: "Other Hospital",
        },
    } as unknown as FinalizedQuestion;
    const matchingLink = buildQuestionLink(leakyMatching, { baseUrl: BASE_URL });
    const matchingMessage = buildQuestionMessage(leakyMatching, { baseUrl: BASE_URL });
    for (const text of [matchingLink, matchingMessage]) {
        assert.equal(text.includes("-122.4001"), false);
        assert.equal(text.includes("37.7999"), false);
        assert.equal(text.includes("Other Hospital"), false);
    }
});

test("question messages describe each type in plain language", () => {
    const radar = buildQuestionMessage(radarQuestion(), { baseUrl: BASE_URL });
    assert.equal(
        radar,
        [
            "Jet Lag Helper question",
            "Radar",
            "Center: 37.77490, -122.41940 (latitude, longitude)",
            "Radius: 1.5 miles",
            "",
            `Open in Jet Lag Helper: ${buildQuestionLink(radarQuestion(), { baseUrl: BASE_URL })}`,
        ].join("\n")
    );

    const matching = buildQuestionMessage(matchingQuestion(), { baseUrl: BASE_URL });
    assert.equal(matching.includes("Matching"), true);
    assert.equal(matching.includes("Category: Hospitals"), true);
    assert.equal(matching.includes("Selected landmark: General Hospital"), true);
    assert.equal(matching.includes("hospitals-2026-12-13"), false);

    const thermometer = buildQuestionMessage(thermometerQuestion(), {
        baseUrl: BASE_URL,
    });
    assert.equal(thermometer.includes("Thermometer"), true);
    assert.equal(thermometer.includes("Start: 37.78000, -122.41000 (latitude, longitude)"), true);
    assert.equal(thermometer.includes("Finish: 37.76000, -122.45000 (latitude, longitude)"), true);
});

test("describeQuestion exposes the same details without private fields", () => {
    assert.deepEqual(describeQuestion(radarQuestion().question), {
        kind: "radar",
        title: "Radar",
        lines: [
            "Center: 37.77490, -122.41940 (latitude, longitude)",
            "Radius: 1.5 miles",
        ],
        summary: "Center: 37.77490, -122.41940 (latitude, longitude) · Radius: 1.5 miles",
    });

    const district = describeQuestion({
        kind: "matching",
        category: MapStatus.SUPERVISOR_DISTRICTS,
        selection: { type: "district", id: "district-9", name: "District 9" },
        revision: null,
    });
    assert.equal(district.title, "Matching");
    assert.deepEqual(district.lines, [
        "Category: Districts",
        "Selected district: District 9",
    ]);
});

test("answer messages include finalized details, the confirmed answer, and the answer link", () => {
    const answerCases: Array<{
        finalized: FinalizedQuestion;
        answer: "keep" | "exclude";
        expected: string;
    }> = [
        { finalized: radarQuestion(), answer: "keep", expected: "Answer: Yes, inside" },
        { finalized: matchingQuestion(), answer: "exclude", expected: "Answer: No, different" },
        { finalized: thermometerQuestion(), answer: "keep", expected: "Answer: Hotter" },
    ];

    for (const { finalized, answer, expected } of answerCases) {
        const answerLink = buildAnswerLink(
            { reference: finalized.reference, answer },
            { baseUrl: BASE_URL }
        );
        const message = buildAnswerMessage(finalized, answer, { baseUrl: BASE_URL });
        assert.equal(message.startsWith("Jet Lag Helper answer\n"), true);
        assert.equal(message.includes(`Answer: ${expected.slice("Answer: ".length)}`), true);
        assert.equal(message.includes(answerLink), true);
        for (const line of describeQuestion(finalized.question).lines) {
            assert.equal(message.includes(line), true);
        }
        const payload = payloadFrom(answerLink, "answer");
        assert.deepEqual(Object.keys(payload).sort(), ["answer", "reference", "version"]);
        assert.equal(payload.reference, finalized.reference);
        assert.equal(payload.answer, answer);
    }

    const matchingMessage = buildAnswerMessage(
        matchingQuestion(),
        "keep",
        { baseUrl: BASE_URL }
    );
    assert.equal(matchingMessage.includes("Selected landmark: General Hospital"), true);
    assert.equal(matchingMessage.includes("Revisions"), false);
});

test("decoding rejects unsupported versions as recoverable states", () => {
    const futureQuestion = linkFor("question", {
        version: 2,
        reference: "ref",
        kind: "radar",
        center: CENTER,
        radiusMiles: 1,
    });
    assert.deepEqual(parseQuestionLink(futureQuestion), {
        ok: false,
        reason: "unsupported-version",
    });
    assert.deepEqual(parseShareLink(futureQuestion), {
        ok: false,
        reason: "unsupported-version",
    });

    const futureAnswer = linkFor("answer", {
        version: 99,
        reference: "ref",
        answer: "keep",
    });
    assert.deepEqual(parseAnswerLink(futureAnswer), {
        ok: false,
        reason: "unsupported-version",
    });
});

test("decoding rejects unreadable input without throwing", () => {
    const samples = [
        "",
        "https://example.test/jetlag-helper/",
        "https://example.test/jetlag-helper/#",
        "https://example.test/jetlag-helper/#other=abc",
        "https://example.test/jetlag-helper/#question=",
        "https://example.test/jetlag-helper/#question=%%%",
        "https://example.test/jetlag-helper/#question=not-valid-base64url!",
        linkForRaw("question", "not json"),
        linkForRaw("answer", "{"),
    ];
    for (const sample of samples) {
        assert.deepEqual(parseShareLink(sample), {
            ok: false,
            reason: "unreadable",
        });
        assert.deepEqual(parseQuestionLink(sample), {
            ok: false,
            reason: "unreadable",
        });
        assert.deepEqual(parseAnswerLink(sample), {
            ok: false,
            reason: "unreadable",
        });
    }
});

function linkForRaw(type: "question" | "answer", raw: string): string {
    return `${BASE_URL}#${type}=${Buffer.from(raw, "utf8").toString("base64url")}`;
}

test("question validation rejects bad references, types, inputs, and extra fields", () => {
    const validRadar = {
        version: 1,
        reference: "ref",
        kind: "radar",
        center: CENTER,
        radiusMiles: 1,
    };
    const invalidPayloads: unknown[] = [
        null,
        [],
        "text",
        { ...validRadar, reference: "" },
        { ...validRadar, reference: "has space" },
        { ...validRadar, reference: 4 },
        { ...validRadar, version: "1" },
        { ...validRadar, version: 0 },
        { ...validRadar, kind: "binary" },
        { ...validRadar, version: undefined },
        { ...validRadar, center: { longitude: -122.4, latitude: 95 } },
        { ...validRadar, center: { longitude: -122.4, latitude: 37.7, extra: 1 } },
        { ...validRadar, radiusMiles: 0 },
        { ...validRadar, radiusMiles: -1 },
        { ...validRadar, radiusMiles: "1" },
        { ...validRadar, anchor: CENTER },
    ];

    for (const payload of invalidPayloads) {
        const result = parseShareLink(linkFor("question", payload));
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.reason, "invalid");
    }

    const matchingBase = {
        version: 1,
        reference: "ref",
        kind: "matching",
        category: MapStatus.HOSPITALS,
        selection: {
            type: "landmark",
            id: "landmark:6:-122.4194:37.7749",
            name: "General Hospital",
        },
        revision: "r1",
    };
    const invalidMatching: unknown[] = [
        { ...matchingBase, category: 0 },
        { ...matchingBase, category: 11 },
        { ...matchingBase, category: 6.5 },
        { ...matchingBase, category: "6" },
        { ...matchingBase, selection: { ...matchingBase.selection, type: "district" } },
        { ...matchingBase, selection: { ...matchingBase.selection, id: "district-9" } },
        {
            ...matchingBase,
            selection: { type: "landmark", id: "landmark:7:-122.4:37.7", name: "Other" },
        },
        { ...matchingBase, selection: { ...matchingBase.selection, name: "  " } },
        { ...matchingBase, selection: { ...matchingBase.selection, id: "" } },
        { ...matchingBase, revision: "" },
        { ...matchingBase, revision: 4 },
        { ...matchingBase, anchor: CENTER },
    ];
    for (const payload of invalidMatching) {
        const result = parseQuestionLink(linkFor("question", payload));
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.reason, "invalid");
    }

    const thermometerBase = {
        version: 1,
        reference: "ref",
        kind: "thermometer",
        start: START,
        finish: FINISH,
    };
    const invalidThermometers: unknown[] = [
        { ...thermometerBase, start: null },
        { ...thermometerBase, finish: { longitude: 181, latitude: 0 } },
        { ...thermometerBase, finish: { ...START } },
        { ...thermometerBase, target: 1 },
    ];
    for (const payload of invalidThermometers) {
        const result = parseQuestionLink(linkFor("question", payload));
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.reason, "invalid");
    }
});

test("unknown Matching revision is valid and represented as null", () => {
    const base = {
        version: 1,
        reference: "ref",
        kind: "matching",
        category: MapStatus.HOSPITALS,
        selection: {
            type: "landmark",
            id: "landmark:6:-122.4194:37.7749",
            name: "General Hospital",
        },
    };
    for (const payload of [base, { ...base, revision: null }]) {
        const result = parseQuestionLink(linkFor("question", payload));
        assert.equal(result.ok, true);
        if (!result.ok) continue;
        assert.equal(result.link.question.kind, "matching");
        if (result.link.question.kind !== "matching") continue;
        assert.equal(result.link.question.revision, null);
    }
});

test("answer validation rejects illegal answers and wrong link types", () => {
    const answers: unknown[] = ["inside", "same", "hotter", true, null, 1, "KEEP"];
    for (const answer of answers) {
        const result = parseAnswerLink(
            linkFor("answer", { version: 1, reference: "ref", answer })
        );
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.reason, "invalid");
    }

    const extra = parseAnswerLink(
        linkFor("answer", {
            version: 1,
            reference: "ref",
            answer: "keep",
            question: { kind: "radar" },
        })
    );
    assert.equal(extra.ok, false);

    const questionLink = buildQuestionLink(radarQuestion(), { baseUrl: BASE_URL });
    assert.equal(parseAnswerLink(questionLink).ok, false);

    assert.equal(answerAllowedFor("radar", "keep"), true);
    assert.equal(answerAllowedFor("matching", "exclude"), true);
    assert.equal(answerAllowedFor("thermometer", "keep"), true);
    assert.equal(answerAllowedFor("radar", "inside"), false);
});

test("the unreadable question copy is exported for recoverable UI states", () => {
    assert.equal(UNREADABLE_QUESTION_LINK_MESSAGE, "This question link couldn’t be opened");
    const content: QuestionContent = radarQuestion().question;
    assert.equal(describeQuestion(content).kind, "radar");
});
