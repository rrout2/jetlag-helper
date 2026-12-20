import { revealDetails } from "./hiderRenderedHelpers.ts";
import { openSharingFromPreview } from "./seekerRenderedHelpers.ts";
import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { HOSPITALS } from "../src/consts/coordinates.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import {
    parseAnswerLink,
    parseQuestionLink,
} from "../src/utils/shareLinks.ts";
import {
    MAP_URL,
    configureGeolocation,
    findDeployedLinks,
    readExchange,
} from "./exchangeHarness.ts";
import { SAVE_DELAY_MS, launchIsolatedDevices } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const HOSPITAL = HOSPITALS.find(({ name }) => name === "CPMC Davies Campus")!;
const HOSPITAL_POINT = {
    latitude: HOSPITAL.latitude,
    longitude: HOSPITAL.longitude,
};

type StoredGame = {
    clues: Array<Record<string, unknown>>;
    pendingQuestions: Array<Record<string, unknown>>;
    retiredQuestionRefs?: string[];
};

async function advance(page: Page) {
    await page.clock.fastForward(SAVE_DELAY_MS);
}

async function storedGame(page: Page): Promise<StoredGame> {
    const raw = await page.evaluate(() => localStorage.getItem("jetlag-helper-state"));
    assert.ok(raw, "expected a saved Seeker game");
    return JSON.parse(raw) as StoredGame;
}

async function waitEnabled(page: Page, testId: string) {
    await page.waitForFunction((id) => {
        const button = document.querySelector(
            `[data-testid="${id}"]`
        ) as HTMLButtonElement | null;
        return Boolean(button && !button.disabled);
    }, testId);
}

async function shareHandoff(page: Page, testId: string): Promise<string> {
    const before = (await readExchange(page)).handoff.calls.length;
    await page.getByTestId(testId).click();
    await page.waitForFunction((previous) => {
        const harness = (
            window as unknown as {
                __tearHarness?: { snapshot(): { handoff: { calls: unknown[] } } };
            }
        ).__tearHarness;
        if (!harness) return false;
        const snapshot = harness.snapshot();
        return snapshot.handoff.calls.length > previous;
    }, before);
    const snapshot = await readExchange(page);
    const message = snapshot.handoff.last?.data.text;
    assert.ok(message, "expected a prepared handoff message");
    return message;
}

async function copyMessage(page: Page, testId: string): Promise<string> {
    const before = (await readExchange(page)).clipboard.calls.length;
    await page.getByTestId(testId).click();
    await page.waitForFunction((previous) => {
        const harness = (
            window as unknown as {
                __tearHarness?: { snapshot(): { clipboard: { calls: unknown[] } } };
            }
        ).__tearHarness;
        if (!harness) return false;
        return harness.snapshot().clipboard.calls.length > previous;
    }, before);
    const snapshot = await readExchange(page);
    const message = snapshot.clipboard.text;
    assert.ok(message, "expected a copied message");
    return message;
}

async function openAsk(page: Page) {
    await page.getByTestId("nav-ask").click();
    await advance(page);
    await page.getByTestId("ask-panel").waitFor();
}

async function askRadarAndShare(page: Page): Promise<string> {
    await openAsk(page);
    await page.getByTestId("ask-radar").click();
    await advance(page);
    await page
        .locator('[data-testid="radar-form"][data-guided-step="radius"]')
        .waitFor();
    await page
        .locator('[data-testid="radar-radius-preset"][data-preset-miles="1"]')
        .click();
    await advance(page);
    await page.waitForFunction(() =>
        document.querySelector('[data-testid="radar-center-status"]')?.textContent?.includes(
            "lat, lng"
        )
    );
    await waitEnabled(page, "radar-confirm-center");
    await page.getByTestId("radar-confirm-center").click();
    await advance(page);
    await openSharingFromPreview(page);
    return shareHandoff(page, "text-handoff-share");
}

async function askMatchingAndShare(page: Page): Promise<string> {
    await openAsk(page);
    await page.getByTestId("ask-matching").click();
    await advance(page);
    await page
        .locator(
            `[data-testid="matching-category"][data-category="${MapStatus.HOSPITALS}"]`
        )
        .click();
    await advance(page);
    await page.getByTestId("matching-selection-name").waitFor();
    assert.match(
        await page.getByTestId("matching-selection-name").innerText(),
        /CPMC Davies Campus/
    );
    await waitEnabled(page, "matching-confirm-selection");
    await page.getByTestId("matching-confirm-selection").click();
    await advance(page);
    await openSharingFromPreview(page);
    return shareHandoff(page, "text-handoff-share");
}

async function askThermometerAndShare(page: Page): Promise<string> {
    await openAsk(page);
    await page.getByTestId("ask-thermometer").click();
    await advance(page);
    await waitEnabled(page, "thermometer-distance-continue");
    await page.getByTestId("thermometer-distance-continue").click();
    await advance(page);
    await page.waitForFunction(() =>
        document
            .querySelector('[data-testid="thermometer-start-status"]')
            ?.textContent?.includes("37.77490")
    );
    await waitEnabled(page, "thermometer-confirm-start");
    await page.getByTestId("thermometer-confirm-start").click();
    await advance(page);
    await page.getByTestId("thermometer-place-finish").click();
    await page
        .getByTestId("thermometer-directions")
        .filter({ hasText: "Click the map to place the finish" })
        .waitFor();
    await page.mouse.click(620, 420);
    await page.waitForFunction(() => {
        const status = document.querySelector(
            '[data-testid="thermometer-finish-status"]'
        )?.textContent;
        return Boolean(status && !status.includes("not pinned"));
    });
    await waitEnabled(page, "thermometer-confirm-finish-location");
    await page.getByTestId("thermometer-confirm-finish-location").click();
    await advance(page);
    await page.getByTestId("thermometer-outcomes").waitFor();
    await openSharingFromPreview(page);
    return shareHandoff(page, "text-handoff-share");
}

async function openHiderQuestion(
    hiderPage: Page,
    questionLink: string,
    point: { latitude: number; longitude: number }
) {
    await configureGeolocation(hiderPage, { mode: "fixed", point });
    await hiderPage.evaluate((href) => {
        window.location.href = href;
    }, questionLink);
    await hiderPage.getByTestId("hider-question-view").waitFor();
    await revealDetails(hiderPage, "hider-question-details");
}

async function confirmHiderPinAndAnswer(
    hiderPage: Page,
    expectedSuggestion: "keep" | "exclude",
    answer: "keep" | "exclude"
) {
    await hiderPage
        .locator('[data-testid="hider-pin-status"][data-pin-state="candidate"]')
        .waitFor();
    await hiderPage.getByTestId("hider-confirm-pin").click();
    await hiderPage
        .locator('[data-testid="hider-pin-status"][data-pin-state="confirmed"]')
        .waitFor();
    await hiderPage
        .locator(
            `[data-testid="hider-assistance"][data-suggestion="${expectedSuggestion}"]`
        )
        .waitFor();
    assert.equal(
        await hiderPage.getByTestId("hider-answer-handoff-share").count(),
        0
    );
    const suggestion = await hiderPage.getByTestId("hider-suggestion").innerText();
    await hiderPage.getByTestId(`hider-answer-${answer}`).click();
    assert.equal(await hiderPage.getByTestId("hider-answer-handoff-copy").count(), 0);
    assert.equal(await hiderPage.getByTestId("hider-question-panel").getAttribute("data-hider-step"), "confirm");
    await hiderPage.getByTestId("hider-confirm-answer").click();
    await hiderPage
        .locator(
            `[data-testid="hider-confirmed-answer"][data-confirmed="${answer}"]`
        )
        .waitFor();
    assert.equal(await hiderPage.getByTestId("hider-confirm-answer").count(), 0);
    return suggestion;
}

async function openSeekerAnswerLink(page: Page, answerLink: string) {
    await page.evaluate((href) => {
        window.location.href = href;
    }, answerLink);
    await page.getByTestId("answer-review-panel").waitFor();
    await advance(page);
    assert.equal(
        await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
        "ready"
    );
}

async function recordReviewedAnswer(page: Page) {
    const record = page.getByRole("button", {
        name: "Record answer",
        exact: true,
    });
    assert.equal(await record.count(), 1, "record action has one clear accessible name");
    await record.click();
    await advance(page);
    await page.getByTestId("answer-summary").waitFor();
}

function remainingPercent(text: string): number {
    const match = /([\d.]+)%/.exec(text);
    assert.ok(match, `expected a percentage in "${text}"`);
    return Number(match[1]);
}

async function assertPersistedClue(
    page: Page,
    expected: {
        kind: "radar" | "matching" | "thermometer";
        reference: string;
        answer: "keep" | "exclude";
        reply: string;
    },
    remainingAfter: string
) {
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await advance(page);
    assert.equal(await page.getByTestId("answer-review-panel").count(), 0);
    const saved = await storedGame(page);
    assert.equal(saved.clues.length, 1);
    assert.equal(saved.pendingQuestions.length, 0);
    assert.equal(saved.clues[0].kind, expected.kind);
    assert.equal(saved.clues[0].reference, expected.reference);
    assert.equal(saved.clues[0].answer, expected.answer);
    assert.equal(
        await page.getByTestId("remaining-percent").innerText().then(remainingPercent),
        remainingPercent(remainingAfter)
    );
    await page.getByTestId("nav-clues").click();
    await advance(page);
    await page.getByTestId("clue-row").first().waitFor();
    assert.equal(await page.getByTestId("clue-row").count(), 1);
    assert.equal(
        await page.getByTestId("clue-row").first().getAttribute("data-clue-kind"),
        expected.kind
    );
    await page.getByTestId("clue-row").first().getByTestId("clue-expand").click();
    await page.getByTestId("clue-details").waitFor();
    assert.equal(await page.getByTestId("clue-reply").innerText(), expected.reply);
    assert.match(
        await page.getByTestId("clue-remaining-after").innerText(),
        /remaining/
    );
}

test("rendered Radar exchange: real question link to Hider answer, Seeker review, record and persisted clue", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: CENTER },
        },
        hider: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "denied" },
        },
    });
    try {
        const { seeker, hider } = devices;
        const seekerPage = seeker.page;
        const hiderPage = hider.page;
        await seekerPage.evaluate(() => {
            localStorage.setItem("seeker-device-marker", "present");
        });

        const questionMessage = await askRadarAndShare(seekerPage);
        assert.match(questionMessage, /Jet Lag Helper question/);
        assert.match(questionMessage, /Center: 37\.77490, -122\.41940/);
        assert.match(questionMessage, /Radius: 1 mile/);
        const [questionLink] = findDeployedLinks(questionMessage);
        assert.ok(questionLink);
        assert.match(
            questionLink,
            /^http:\/\/jetlag\.localhost\/jetlag-helper\/#question=/
        );
        const parsedQuestion = parseQuestionLink(questionLink);
        assert.ok(parsedQuestion.ok);
        if (!parsedQuestion.ok) return;
        const reference = parsedQuestion.link.reference;

        await seekerPage.getByTestId("pending-panel").waitFor();
        const pendingGame = await storedGame(seekerPage);
        assert.equal(pendingGame.pendingQuestions.length, 1);
        assert.equal(pendingGame.pendingQuestions[0].id, reference);
        assert.equal(pendingGame.clues.length, 0);

        assert.equal(
            await hiderPage.evaluate(() => localStorage.getItem("seeker-device-marker")),
            null,
            "Hider is a separate local-state instance"
        );
        await openHiderQuestion(hiderPage, questionLink, CENTER);
        assert.equal(
            await hiderPage
                .getByTestId("hider-question-view")
                .getAttribute("data-question-kind"),
            "radar"
        );
        assert.match(
            await hiderPage.getByTestId("hider-question-details").innerText(),
            /Center: 37\.77490, -122\.41940[\s\S]*Radius: 1 mile/
        );
        const suggestion = await confirmHiderPinAndAnswer(hiderPage, "keep", "keep");
        assert.match(
            suggestion,
            /Inside/
        );

        const answerMessage = await shareHandoff(
            hiderPage,
            "hider-answer-handoff-share"
        );
        assert.match(answerMessage, /Jet Lag Helper answer/);
        assert.match(answerMessage, /Answer: Yes, inside/);
        const [answerLink] = findDeployedLinks(answerMessage);
        assert.ok(answerLink);
        assert.match(answerLink, /^http:\/\/jetlag\.localhost\/jetlag-helper\/#answer=/);
        const parsedAnswer = parseAnswerLink(answerLink);
        assert.ok(parsedAnswer.ok);
        if (!parsedAnswer.ok) return;
        assert.equal(parsedAnswer.link.reference, reference);
        assert.equal(parsedAnswer.link.answer, "keep");
        const hiderStoredState = await hiderPage.evaluate(() =>
            localStorage.getItem("jetlag-helper-state")
        );
        if (hiderStoredState !== null) {
            const hiderGame = JSON.parse(hiderStoredState) as StoredGame;
            assert.equal(hiderGame.clues.length, 0);
            assert.equal(hiderGame.pendingQuestions.length, 0);
        }

        const remainingBefore = await seekerPage
            .getByTestId("remaining-percent")
            .innerText();
        await openSeekerAnswerLink(seekerPage, answerLink);
        assert.equal(
            await seekerPage
                .getByTestId("answer-review-panel")
                .getAttribute("data-question-kind"),
            "radar"
        );
        await seekerPage.getByText("Question details", { exact: true }).click();
        assert.match(
            await seekerPage.getByTestId("answer-review-question").innerText(),
            /Center: 37\.77490, -122\.41940[\s\S]*Radius: 1 mile/
        );
        assert.match(
            await seekerPage.getByTestId("answer-review-answer").innerText(),
            /Yes, inside/
        );
        assert.equal((await storedGame(seekerPage)).clues.length, 0);

        await recordReviewedAnswer(seekerPage);
        assert.equal(new URL(seekerPage.url()).hash, "");
        const remainingAfter = await seekerPage
            .getByTestId("remaining-percent")
            .innerText();
        assert.ok(
            remainingPercent(remainingAfter) < remainingPercent(remainingBefore),
            "recording the answer narrows the search area"
        );
        const recorded = await storedGame(seekerPage);
        assert.equal(recorded.clues.length, 1);
        assert.equal(recorded.pendingQuestions.length, 0);
        assert.equal(recorded.clues[0].reference, reference);
        assert.equal(recorded.clues[0].kind, "radar");
        assert.equal(recorded.clues[0].answer, "keep");
        assert.equal(recorded.clues[0].radiusMiles, 1);
        assert.match(
            await seekerPage.getByTestId("answer-summary-impact").innerText(),
            /eliminated/
        );
        assert.match(
            await seekerPage.getByTestId("answer-summary-remaining").innerText(),
            /of the city remains/
        );

        await assertPersistedClue(
            seekerPage,
            { kind: "radar", reference, answer: "keep", reply: "Yes, inside" },
            remainingAfter
        );
    } finally {
        await devices.close();
    }
});

test("rendered Matching exchange: real question link freezes selection and revision through Hider copy and Seeker record", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: HOSPITAL_POINT },
        },
        hider: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "denied" },
        },
    });
    try {
        const { seeker, hider } = devices;
        const seekerPage = seeker.page;
        const hiderPage = hider.page;

        const questionMessage = await askMatchingAndShare(seekerPage);
        assert.match(questionMessage, /Category: Hospitals/);
        assert.match(questionMessage, /Selected landmark: CPMC Davies Campus/);
        const [questionLink] = findDeployedLinks(questionMessage);
        assert.ok(questionLink);
        assert.match(
            questionLink,
            /^http:\/\/jetlag\.localhost\/jetlag-helper\/#question=/
        );
        const parsedQuestion = parseQuestionLink(questionLink);
        assert.ok(parsedQuestion.ok);
        if (!parsedQuestion.ok) return;
        const reference = parsedQuestion.link.reference;
        const savedPending = await storedGame(seekerPage);
        assert.equal(savedPending.pendingQuestions.length, 1);
        const pending = savedPending.pendingQuestions[0] as {
            id: string;
            finalized: {
                question: {
                    kind: string;
                    revision: string | null;
                    selection: { id: string; name: string };
                };
            };
        };
        assert.equal(pending.id, reference);
        assert.equal(pending.finalized.question.kind, "matching");
        assert.equal(pending.finalized.question.selection.name, "CPMC Davies Campus");
        assert.equal(
            typeof pending.finalized.question.revision === "string" &&
                pending.finalized.question.revision.length > 0,
            true,
            "finalized Matching payload captures the relevant data revision"
        );

        await openHiderQuestion(hiderPage, questionLink, HOSPITAL_POINT);
        assert.equal(
            await hiderPage
                .getByTestId("hider-question-view")
                .getAttribute("data-question-kind"),
            "matching"
        );
        assert.match(
            await hiderPage.getByTestId("hider-question-details").innerText(),
            /Category: Hospitals[\s\S]*Selected landmark: CPMC Davies Campus/
        );
        const suggestion = await confirmHiderPinAndAnswer(hiderPage, "keep", "keep");
        assert.match(
            suggestion,
            /Suggested answer:\s*Same/
        );

        const answerMessage = await copyMessage(
            hiderPage,
            "hider-answer-handoff-copy"
        );
        assert.equal(
            await hiderPage.getByTestId("hider-answer-handoff-status").innerText(),
            "Copied"
        );
        assert.match(answerMessage, /Jet Lag Helper answer/);
        assert.match(answerMessage, /Answer: Yes, same/);
        const [answerLink] = findDeployedLinks(answerMessage);
        assert.ok(answerLink);
        assert.match(answerLink, /^http:\/\/jetlag\.localhost\/jetlag-helper\/#answer=/);
        const parsedAnswer = parseAnswerLink(answerLink);
        assert.ok(parsedAnswer.ok);
        if (!parsedAnswer.ok) return;
        assert.equal(parsedAnswer.link.reference, reference);
        assert.equal(parsedAnswer.link.answer, "keep");

        const remainingBefore = await seekerPage
            .getByTestId("remaining-percent")
            .innerText();
        await openSeekerAnswerLink(seekerPage, answerLink);
        await seekerPage.getByText("Question details", { exact: true }).click();
        assert.match(
            await seekerPage.getByTestId("answer-review-question").innerText(),
            /Category: Hospitals[\s\S]*Selected landmark: CPMC Davies Campus/
        );
        assert.match(
            await seekerPage.getByTestId("answer-review-answer").innerText(),
            /Yes, same/
        );
        await recordReviewedAnswer(seekerPage);
        const remainingAfter = await seekerPage
            .getByTestId("remaining-percent")
            .innerText();
        assert.ok(remainingPercent(remainingAfter) < remainingPercent(remainingBefore));
        const recorded = await storedGame(seekerPage);
        assert.equal(recorded.clues.length, 1);
        assert.equal(recorded.pendingQuestions.length, 0);
        assert.equal(recorded.clues[0].kind, "matching");
        assert.equal(recorded.clues[0].reference, reference);
        assert.equal(recorded.clues[0].answer, "keep");
        assert.equal(recorded.clues[0].label, "CPMC Davies Campus");

        await assertPersistedClue(
            seekerPage,
            { kind: "matching", reference, answer: "keep", reply: "Yes, same" },
            remainingAfter
        );
    } finally {
        await devices.close();
    }
});

test("rendered Thermometer exchange: real question link to Hider answer, Seeker review and persisted deduction", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: CENTER },
        },
        hider: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "denied" },
        },
    });
    try {
        const { seeker, hider } = devices;
        const seekerPage = seeker.page;
        const hiderPage = hider.page;

        const questionMessage = await askThermometerAndShare(seekerPage);
        assert.match(questionMessage, /Start: 37\.77490, -122\.41940/);
        assert.match(questionMessage, /Finish: /);
        const [questionLink] = findDeployedLinks(questionMessage);
        assert.ok(questionLink);
        assert.match(
            questionLink,
            /^http:\/\/jetlag\.localhost\/jetlag-helper\/#question=/
        );
        const parsedQuestion = parseQuestionLink(questionLink);
        assert.ok(parsedQuestion.ok);
        if (!parsedQuestion.ok) return;
        assert.equal(parsedQuestion.link.question.kind, "thermometer");
        if (parsedQuestion.link.question.kind !== "thermometer") return;
        const reference = parsedQuestion.link.reference;
        const finish = parsedQuestion.link.question.finish;
        const savedPending = await storedGame(seekerPage);
        assert.equal(savedPending.pendingQuestions.length, 1);
        assert.equal(savedPending.pendingQuestions[0].id, reference);

        await openHiderQuestion(hiderPage, questionLink, finish);
        assert.equal(
            await hiderPage
                .getByTestId("hider-question-view")
                .getAttribute("data-question-kind"),
            "thermometer"
        );
        assert.match(
            await hiderPage.getByTestId("hider-question-details").innerText(),
            /Start: 37\.77490, -122\.41940[\s\S]*Finish: /
        );
        const suggestion = await confirmHiderPinAndAnswer(hiderPage, "keep", "keep");
        assert.match(
            suggestion,
            /Hotter/
        );

        const answerMessage = await shareHandoff(
            hiderPage,
            "hider-answer-handoff-share"
        );
        assert.match(answerMessage, /Answer: Hotter/);
        const [answerLink] = findDeployedLinks(answerMessage);
        assert.ok(answerLink);
        assert.match(answerLink, /^http:\/\/jetlag\.localhost\/jetlag-helper\/#answer=/);
        const parsedAnswer = parseAnswerLink(answerLink);
        assert.ok(parsedAnswer.ok);
        if (!parsedAnswer.ok) return;
        assert.equal(parsedAnswer.link.reference, reference);
        assert.equal(parsedAnswer.link.answer, "keep");

        const remainingBefore = await seekerPage
            .getByTestId("remaining-percent")
            .innerText();
        await openSeekerAnswerLink(seekerPage, answerLink);
        await seekerPage.getByText("Question details", { exact: true }).click();
        assert.match(
            await seekerPage.getByTestId("answer-review-question").innerText(),
            /Start: 37\.77490, -122\.41940[\s\S]*Finish: /
        );
        assert.match(
            await seekerPage.getByTestId("answer-review-answer").innerText(),
            /Hotter/
        );
        await recordReviewedAnswer(seekerPage);
        const remainingAfter = await seekerPage
            .getByTestId("remaining-percent")
            .innerText();
        assert.ok(remainingPercent(remainingAfter) < remainingPercent(remainingBefore));
        const recorded = await storedGame(seekerPage);
        assert.equal(recorded.clues.length, 1);
        assert.equal(recorded.pendingQuestions.length, 0);
        assert.equal(recorded.clues[0].kind, "thermometer");
        assert.equal(recorded.clues[0].reference, reference);
        assert.equal(recorded.clues[0].answer, "keep");
        const thermometer = (
            recorded.clues[0] as {
                thermometer?: {
                    start: { latitude: number; longitude: number };
                    finish: { latitude: number; longitude: number };
                };
            }
        ).thermometer;
        assert.ok(thermometer);
        assert.ok(Math.abs(thermometer.start.latitude - CENTER.latitude) < 1e-9);
        assert.ok(Math.abs(thermometer.finish.latitude - finish.latitude) < 1e-9);
        assert.ok(Math.abs(thermometer.finish.longitude - finish.longitude) < 1e-9);

        await assertPersistedClue(
            seekerPage,
            { kind: "thermometer", reference, answer: "keep", reply: "Hotter" },
            remainingAfter
        );
    } finally {
        await devices.close();
    }
});
