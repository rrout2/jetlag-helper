import { LANDMARK_LAYERS, MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import type { CluePoint } from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";
import type { MatchingMetadata } from "./matchingMetadata.ts";
import type { QuestionAnswer } from "./questionOutcome.ts";
import {
    QUESTION_KIND_LABELS,
    replyLabel,
    type QuestionKind,
} from "./questionLabels.ts";
import {
    MIN_THERMOMETER_SEPARATION_MILES,
    thermometerDistanceMiles,
} from "./thermometerQuestion.ts";

/**
 * The shared question/answer link contract and readable message builders.
 *
 * Both players exchange self-contained links with no server state. The
 * versioned payload lives in the URL fragment so it never reaches the host:
 *
 *   <baseUrl>#question=<base64url(JSON question payload)>
 *   <baseUrl>#answer=<base64url(JSON answer payload)>
 *
 * Builders accept only the explicit shareable fields below. Seeker location,
 * Hider location, map work and other intermediate state cannot be encoded or
 * included in readable messages because they are not part of these types.
 */

export const SHARE_LINK_VERSION = 1;
export const DEFAULT_SHARE_BASE_URL = "/jetlag-helper/";
export const UNREADABLE_QUESTION_LINK_MESSAGE = "This question link couldn’t be opened";

const QUESTION_FRAGMENT_KEY = "question";
const ANSWER_FRAGMENT_KEY = "answer";
const MAX_REFERENCE_LENGTH = 128;
const MAX_SELECTION_NAME_LENGTH = 200;
const MAX_REVISION_LENGTH = 200;
const REFERENCE_PATTERN = /^[\x21-\x7e]+$/;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

/** Opaque identity for one finalized question. Never derived from its contents. */
export type QuestionReference = string;

export type RadarQuestionContent = {
    kind: "radar";
    center: CluePoint;
    /** Positive straight-line radius in miles. */
    radiusMiles: number;
};

export type MatchingSelectionType = "landmark" | "district";

export type MatchingSelectionContent = {
    /** Landmark or district, matching the selected category. */
    type: MatchingSelectionType;
    /** Exact stable key: `landmark:<category>:<longitude>:<latitude>` or `district-<number>`. */
    id: string;
    /** Readable name shown even when local map data cannot resolve the id. */
    name: string;
};

export type MatchingQuestionContent = {
    kind: "matching";
    category: MapStatusType;
    selection: MatchingSelectionContent;
    /**
     * Revision of the selected landmark category or the district boundaries.
     * Null means unknown; an unknown revision is valid and disables assistance.
     */
    revision: string | null;
};

export type ThermometerQuestionContent = {
    kind: "thermometer";
    start: CluePoint;
    finish: CluePoint;
};

export type QuestionContent =
    | RadarQuestionContent
    | MatchingQuestionContent
    | ThermometerQuestionContent;

/** A finalized question frozen for sharing under its stable reference. */
export type FinalizedQuestion = {
    reference: QuestionReference;
    question: QuestionContent;
};

/** The Hider's confirmed answer to one referenced question. */
export type ConfirmedAnswer = {
    reference: QuestionReference;
    answer: QuestionAnswer;
};

export type QuestionLink = FinalizedQuestion & { type: "question" };
export type AnswerLink = ConfirmedAnswer & { type: "answer" };
export type ShareLink = QuestionLink | AnswerLink;

/**
 * `unreadable`: not a share link or the fragment cannot be decoded.
 * `unsupported-version`: a well-formed envelope uses a version this app lacks.
 * `invalid`: the payload decoded but violates the contract.
 */
export type ShareLinkErrorReason = "unreadable" | "unsupported-version" | "invalid";

export type ShareLinkParseResult =
    | { ok: true; link: ShareLink }
    | { ok: false; reason: ShareLinkErrorReason };

export type QuestionLinkParseResult =
    | { ok: true; link: QuestionLink }
    | { ok: false; reason: ShareLinkErrorReason };

export type AnswerLinkParseResult =
    | { ok: true; link: AnswerLink }
    | { ok: false; reason: ShareLinkErrorReason };

export type LinkOptions = {
    /** Deployed app base URL; defaults to Vite's BASE_URL. */
    baseUrl?: string;
};

export type QuestionDescription = {
    kind: QuestionKind;
    title: string;
    lines: string[];
    summary: string;
};

const LEGAL_ANSWERS: Record<QuestionKind, readonly QuestionAnswer[]> = {
    radar: ["keep", "exclude"],
    matching: ["keep", "exclude"],
    thermometer: ["keep", "exclude"],
};

/** Stable reference factory; centralized so pending ids and links agree. */
export function createQuestionReference(): QuestionReference {
    return globalThis.crypto.randomUUID();
}

export function isQuestionReference(value: unknown): value is QuestionReference {
    return typeof value === "string" &&
        value.length > 0 &&
        value.length <= MAX_REFERENCE_LENGTH &&
        REFERENCE_PATTERN.test(value) &&
        value.trim() === value;
}

export function isShareAnswer(value: unknown): value is QuestionAnswer {
    return value === "keep" || value === "exclude";
}

/** Check an answer against the rules for the referenced question's type. */
export function answerAllowedFor(
    kind: QuestionKind,
    answer: unknown
): answer is QuestionAnswer {
    return Object.hasOwn(LEGAL_ANSWERS, kind) &&
        (LEGAL_ANSWERS[kind] as readonly unknown[]).includes(answer);
}

/**
 * Capture the shareable part of Matching metadata, dropping the search anchor
 * and preserving the exact finalized selection (including a manual override).
 */
export function matchingQuestionContent(
    metadata: Pick<MatchingMetadata, "category" | "sourceKey" | "label">,
    revision: string | null = null
): MatchingQuestionContent {
    const normalizedRevision = typeof revision === "string" && revision.trim() !== ""
        ? revision
        : null;
    return {
        kind: "matching",
        category: metadata.category,
        selection: {
            type: metadata.category === MapStatus.SUPERVISOR_DISTRICTS
                ? "district"
                : "landmark",
            id: metadata.sourceKey,
            name: metadata.label,
        },
        revision: normalizedRevision,
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
    record: Record<string, unknown>,
    allowed: readonly string[]
): boolean {
    return Object.keys(record).every((key) => allowed.includes(key));
}

function isPointPayload(value: unknown): value is CluePoint {
    return isGeoPoint(value) &&
        isRecord(value) &&
        hasOnlyKeys(value, ["longitude", "latitude"]);
}

function isMatchingCategory(value: unknown): value is MapStatusType {
    return typeof value === "number" &&
        Number.isInteger(value) &&
        value >= MapStatus.AQUARIUM &&
        value <= MapStatus.FOREIGN_CONSULATES;
}

function isLandmarkIdForCategory(id: string, category: MapStatusType): boolean {
    const parts = id.split(":");
    if (parts.length !== 4 || parts[0] !== "landmark" || parts[1] !== String(category)) {
        return false;
    }
    const [, , longitude, latitude] = parts;
    return longitude !== "" &&
        latitude !== "" &&
        Number.isFinite(Number(longitude)) &&
        Number.isFinite(Number(latitude));
}

function isDistrictId(id: string): boolean {
    return /^district-[1-9]\d*$/.test(id);
}

function isSelectionName(value: unknown): value is string {
    return typeof value === "string" &&
        value.trim() !== "" &&
        value.length <= MAX_SELECTION_NAME_LENGTH &&
        !CONTROL_CHARACTER_PATTERN.test(value);
}

function isRevision(value: unknown): value is string {
    return typeof value === "string" &&
        value.trim() !== "" &&
        value.length <= MAX_REVISION_LENGTH &&
        !CONTROL_CHARACTER_PATTERN.test(value);
}

function isMatchingSelection(
    value: unknown,
    category: MapStatusType
): value is MatchingSelectionContent {
    if (!isRecord(value) || !hasOnlyKeys(value, ["type", "id", "name"])) {
        return false;
    }
    if (value.type !== "landmark" && value.type !== "district") return false;
    if (typeof value.id !== "string" || !isSelectionName(value.name)) return false;
    if (value.type === "district") {
        return category === MapStatus.SUPERVISOR_DISTRICTS &&
            isDistrictId(value.id);
    }
    return category !== MapStatus.SUPERVISOR_DISTRICTS &&
        isLandmarkIdForCategory(value.id, category);
}

function questionPayload(finalized: FinalizedQuestion): Record<string, unknown> {
    const { reference, question } = finalized;
    if (question.kind === "radar") {
        return {
            version: SHARE_LINK_VERSION,
            reference,
            kind: "radar",
            center: {
                longitude: question.center?.longitude,
                latitude: question.center?.latitude,
            },
            radiusMiles: question.radiusMiles,
        };
    }
    if (question.kind === "matching") {
        const payload: Record<string, unknown> = {
            version: SHARE_LINK_VERSION,
            reference,
            kind: "matching",
            category: question.category,
            selection: {
                type: question.selection?.type,
                id: question.selection?.id,
                name: question.selection?.name,
            },
        };
        if (question.revision !== null) {
            payload.revision = question.revision;
        }
        return payload;
    }
    return {
        version: SHARE_LINK_VERSION,
        reference,
        kind: "thermometer",
        start: {
            longitude: question.start?.longitude,
            latitude: question.start?.latitude,
        },
        finish: {
            longitude: question.finish?.longitude,
            latitude: question.finish?.latitude,
        },
    };
}

function answerPayload(confirmed: ConfirmedAnswer): Record<string, unknown> {
    return {
        version: SHARE_LINK_VERSION,
        reference: confirmed.reference,
        answer: confirmed.answer,
    };
}

function encodeBase64Url(text: string): string {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary)
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
}

function decodeBase64Url(value: string): string | null {
    if (value.length === 0 || !BASE64URL_PATTERN.test(value)) return null;
    const padding = (4 - (value.length % 4)) % 4;
    if (value.length % 4 === 1) return null;
    try {
        const binary = atob(
            value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padding)
        );
        const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        // Malformed fragments are recoverable UI states, never exceptions.
        return null;
    }
}

function deployedBaseUrl(): string {
    try {
        // Vite replaces this exact expression with the deployed base path.
        const baseUrl: string | undefined = import.meta.env.BASE_URL;
        return baseUrl ?? DEFAULT_SHARE_BASE_URL;
    } catch {
        // Outside Vite (focused Node tests), use the deployed path fallback.
        return DEFAULT_SHARE_BASE_URL;
    }
}

function browserOrigin(): string | null {
    try {
        if (typeof window === "undefined") return null;
        const { protocol, origin } = window.location;
        if (protocol !== "http:" && protocol !== "https:") return null;
        if (typeof origin !== "string" || origin === "" || origin === "null") return null;
        return origin;
    } catch {
        return null;
    }
}

function resolveDeployedBaseUrl(baseUrl: string): string {
    const origin = browserOrigin();
    if (origin === null) return baseUrl;
    try {
        const resolved = new URL(baseUrl, `${origin}/`);
        if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
            return baseUrl;
        }
        return resolved.href;
    } catch {
        return baseUrl;
    }
}

function normalizeBaseUrl(baseUrl: string | undefined): string {
    const explicit = baseUrl !== undefined;
    const chosen = (baseUrl ?? deployedBaseUrl()).trim();
    const normalized = chosen === ""
        ? "/"
        : chosen.endsWith("/")
            ? chosen
            : `${chosen}/`;
    // Copied links must work on another device; only the default path
    // resolves against the running HTTP(S) app origin.
    return explicit ? normalized : resolveDeployedBaseUrl(normalized);
}

function linkFor(
    type: "question" | "answer",
    payload: Record<string, unknown>,
    options: LinkOptions
): string {
    const encoded = encodeBase64Url(JSON.stringify(payload));
    return `${normalizeBaseUrl(options.baseUrl)}#${type}=${encoded}`;
}

function invalidBuilderInput(label: string): Error {
    return new Error(`Invalid shareable ${label}.`);
}

export function buildQuestionLink(
    finalized: FinalizedQuestion,
    options: LinkOptions = {}
): string {
    const payload = questionPayload(finalized);
    const checked = parseQuestionPayload(payload);
    if (!checked.ok) throw invalidBuilderInput("question");
    return linkFor(QUESTION_FRAGMENT_KEY, payload, options);
}

export function buildAnswerLink(
    confirmed: ConfirmedAnswer,
    options: LinkOptions = {}
): string {
    const payload = answerPayload(confirmed);
    const checked = parseAnswerPayload(payload);
    if (!checked.ok) throw invalidBuilderInput("answer");
    return linkFor(ANSWER_FRAGMENT_KEY, payload, options);
}

/** Validate a frozen finalized question (used for stored pending payloads). */
export function isFinalizedQuestion(value: unknown): value is FinalizedQuestion {
    if (
        !isRecord(value) ||
        !hasOnlyKeys(value, ["reference", "question"]) ||
        !isQuestionReference(value.reference) ||
        !isRecord(value.question)
    ) {
        return false;
    }
    const payload = questionPayload(value as FinalizedQuestion);
    return parseQuestionPayload(payload).ok;
}

type PayloadResult<T> =
    | { ok: true; value: T }
    | { ok: false; reason: ShareLinkErrorReason };

function checkVersion(record: Record<string, unknown>): ShareLinkErrorReason | null {
    if (!Object.hasOwn(record, "version")) return "invalid";
    const version = record.version;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
        return "invalid";
    }
    return version === SHARE_LINK_VERSION ? null : "unsupported-version";
}

function parseQuestionPayload(
    record: Record<string, unknown>
): PayloadResult<QuestionContent> {
    const versionProblem = checkVersion(record);
    if (versionProblem !== null) return { ok: false, reason: versionProblem };
    if (!isQuestionReference(record.reference)) return { ok: false, reason: "invalid" };

    const kind = record.kind;
    if (kind === "radar") {
        if (!hasOnlyKeys(record, ["version", "reference", "kind", "center", "radiusMiles"])) {
            return { ok: false, reason: "invalid" };
        }
        if (!isPointPayload(record.center)) return { ok: false, reason: "invalid" };
        if (
            typeof record.radiusMiles !== "number" ||
            !Number.isFinite(record.radiusMiles) ||
            record.radiusMiles <= 0
        ) {
            return { ok: false, reason: "invalid" };
        }
        return {
            ok: true,
            value: {
                kind: "radar",
                center: {
                    longitude: record.center.longitude,
                    latitude: record.center.latitude,
                },
                radiusMiles: record.radiusMiles,
            },
        };
    }

    if (kind === "matching") {
        if (
            !hasOnlyKeys(record, [
                "version",
                "reference",
                "kind",
                "category",
                "selection",
                "revision",
            ])
        ) {
            return { ok: false, reason: "invalid" };
        }
        if (!isMatchingCategory(record.category)) return { ok: false, reason: "invalid" };
        if (!isMatchingSelection(record.selection, record.category)) {
            return { ok: false, reason: "invalid" };
        }
        const revision = Object.hasOwn(record, "revision") ? record.revision : null;
        if (revision !== null && !isRevision(revision)) {
            return { ok: false, reason: "invalid" };
        }
        return {
            ok: true,
            value: {
                kind: "matching",
                category: record.category,
                selection: {
                    type: record.selection.type,
                    id: record.selection.id,
                    name: record.selection.name,
                },
                revision,
            },
        };
    }

    if (kind === "thermometer") {
        if (!hasOnlyKeys(record, ["version", "reference", "kind", "start", "finish"])) {
            return { ok: false, reason: "invalid" };
        }
        if (!isPointPayload(record.start) || !isPointPayload(record.finish)) {
            return { ok: false, reason: "invalid" };
        }
        const start = {
            longitude: record.start.longitude,
            latitude: record.start.latitude,
        };
        const finish = {
            longitude: record.finish.longitude,
            latitude: record.finish.latitude,
        };
        const separatedMiles = thermometerDistanceMiles(start, finish);
        if (
            !Number.isFinite(separatedMiles) ||
            separatedMiles < MIN_THERMOMETER_SEPARATION_MILES
        ) {
            return { ok: false, reason: "invalid" };
        }
        return {
            ok: true,
            value: { kind: "thermometer", start, finish },
        };
    }

    return { ok: false, reason: "invalid" };
}

function parseAnswerPayload(
    record: Record<string, unknown>
): PayloadResult<QuestionAnswer> {
    const versionProblem = checkVersion(record);
    if (versionProblem !== null) return { ok: false, reason: versionProblem };
    if (!hasOnlyKeys(record, ["version", "reference", "answer"])) {
        return { ok: false, reason: "invalid" };
    }
    if (!isQuestionReference(record.reference)) return { ok: false, reason: "invalid" };
    if (!isShareAnswer(record.answer)) return { ok: false, reason: "invalid" };
    return { ok: true, value: record.answer };
}

function extractFragment(input: string): string | null {
    if (typeof input !== "string") return null;
    if (input.startsWith("#")) return input.length > 1 ? input.slice(1) : null;
    const hashIndex = input.indexOf("#");
    if (hashIndex === -1) return null;
    const fragment = input.slice(hashIndex + 1);
    return fragment.length > 0 ? fragment : null;
}

type DecodedFragment =
    | {
          ok: true;
          type: "question" | "answer";
          payload: Record<string, unknown>;
      }
    | { ok: false; reason: ShareLinkErrorReason };

function decodeFragment(input: string): DecodedFragment {
    const fragment = extractFragment(input);
    if (fragment === null) return { ok: false, reason: "unreadable" };
    const equalsIndex = fragment.indexOf("=");
    if (equalsIndex <= 0) return { ok: false, reason: "unreadable" };
    const key = fragment.slice(0, equalsIndex);
    if (key !== QUESTION_FRAGMENT_KEY && key !== ANSWER_FRAGMENT_KEY) {
        return { ok: false, reason: "unreadable" };
    }
    const encoded = fragment.slice(equalsIndex + 1);
    const json = decodeBase64Url(encoded);
    if (json === null) return { ok: false, reason: "unreadable" };

    let parsed: unknown;
    try {
        parsed = JSON.parse(json) as unknown;
    } catch {
        // A corrupt fragment is a recoverable state, not an exception.
        return { ok: false, reason: "unreadable" };
    }
    if (!isRecord(parsed)) return { ok: false, reason: "invalid" };
    return { ok: true, type: key === QUESTION_FRAGMENT_KEY ? "question" : "answer", payload: parsed };
}

export function parseShareLink(input: string): ShareLinkParseResult {
    const decoded = decodeFragment(input);
    if (!decoded.ok) return decoded;

    if (decoded.type === "question") {
        const payload = parseQuestionPayload(decoded.payload);
        if (!payload.ok) return payload;
        const reference = decoded.payload.reference as QuestionReference;
        return {
            ok: true,
            link: {
                type: "question",
                reference,
                question: payload.value,
            },
        };
    }

    const answer = parseAnswerPayload(decoded.payload);
    if (!answer.ok) return answer;
    const reference = decoded.payload.reference as QuestionReference;
    return {
        ok: true,
        link: { type: "answer", reference, answer: answer.value },
    };
}

export function parseQuestionLink(input: string): QuestionLinkParseResult {
    const shared = parseShareLink(input);
    if (!shared.ok) return shared;
    if (shared.link.type !== "question") return { ok: false, reason: "invalid" };
    return { ok: true, link: shared.link };
}

export function parseAnswerLink(input: string): AnswerLinkParseResult {
    const shared = parseShareLink(input);
    if (!shared.ok) return shared;
    if (shared.link.type !== "answer") return { ok: false, reason: "invalid" };
    return { ok: true, link: shared.link };
}

function formatCoordinate(point: CluePoint): string {
    return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}

function formatPoint(label: string, point: CluePoint): string {
    return `${label}: ${formatCoordinate(point)} (latitude, longitude)`;
}

function formatRadius(miles: number): string {
    return `Radius: ${miles} ${miles === 1 ? "mile" : "miles"}`;
}

function matchingCategoryLabel(category: MapStatusType): string {
    return LANDMARK_LAYERS.find(({ value }) => value === category)?.label ?? "Matching";
}

/** Plain-language finalized question details shared by messages and panels. */
export function describeQuestion(question: QuestionContent): QuestionDescription {
    const kind = question.kind;
    const title = QUESTION_KIND_LABELS[kind];
    let lines: string[];

    if (question.kind === "radar") {
        lines = [
            formatPoint("Center", question.center),
            formatRadius(question.radiusMiles),
        ];
    } else if (question.kind === "matching") {
        lines = [
            `Category: ${matchingCategoryLabel(question.category)}`,
            `Selected ${question.selection.type}: ${question.selection.name}`,
        ];
    } else {
        lines = [
            formatPoint("Start", question.start),
            formatPoint("Finish", question.finish),
        ];
    }

    return {
        kind,
        title,
        lines,
        summary: lines.join(" · "),
    };
}

export function buildQuestionMessage(
    finalized: FinalizedQuestion,
    options: LinkOptions = {}
): string {
    const description = describeQuestion(finalized.question);
    return [
        "Jet Lag Helper question",
        description.title,
        ...description.lines,
        "",
        `Open in Jet Lag Helper: ${buildQuestionLink(finalized, options)}`,
    ].join("\n");
}

export function buildAnswerMessage(
    question: FinalizedQuestion,
    answer: QuestionAnswer,
    options: LinkOptions = {}
): string {
    if (!answerAllowedFor(question.question.kind, answer)) {
        throw invalidBuilderInput("answer");
    }
    const description = describeQuestion(question.question);
    const answerLink = buildAnswerLink(
        { reference: question.reference, answer },
        options
    );
    return [
        "Jet Lag Helper answer",
        description.title,
        ...description.lines,
        `Answer: ${replyLabel(description.kind, answer)}`,
        "",
        `Open in Jet Lag Helper: ${answerLink}`,
    ].join("\n");
}
