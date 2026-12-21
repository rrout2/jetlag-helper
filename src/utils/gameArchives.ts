import type { Clue } from "./clues.ts";
import { DRAFT_STORAGE_KEY } from "./questionDraft.ts";
import { ACTIVE_WALK_STORAGE_KEY } from "./liveWalk.ts";
import type { PendingQuestion } from "./pendingQuestions.ts";
import { formatPercent } from "./percent.ts";
import { isQuestionKind, replyLabel } from "./questionLabels.ts";
import { readStoredJson, readStoredRecord } from "./localJson.ts";
import { clearHiderLocation } from "./hiderLocation.ts";
import { clearAskHintDismissed } from "./uiPreferences.ts";
import {
    GAME_STORAGE_KEY,
    clearDisplayPreferences,
    clearSavedGameRecord,
    isFutureSaveVersion,
    loadSavedGameRecord,
    preserveRejectedSave,
    saveVersionForWrite,
    stripLegacyPreferenceFields,
} from "./saveState.ts";

export const ARCHIVES_STORAGE_KEY = "jetlag-helper-archives";

/** The parts of the active game that every question type shares. */
export type GameSnapshot = {
    clues: Clue[];
    pendingQuestions?: PendingQuestion[];
};

/**
 * A saved copy of a game. `game` is the active-game record verbatim rather
 * than a copy of today's fields, so work added by later tickets (drafts,
 * active walks, layers) travels with the archive and comes back on restore.
 */
export type GameArchive = {
    id: string;
    archivedAt: string;
    startedAt: string;
    clueCount: number;
    /** Fraction of the playable area still possible; 0 for an empty area. */
    remainingFraction: number | null;
    game: Record<string, unknown>;
    /** The unfinished-question slot, kept opaque for the same reason. */
    draft?: Record<string, unknown> | null;
    /** A live walk outside the draft slot, kept opaque for the same reason. */
    activeWalk?: Record<string, unknown> | null;
};

const CORE_GAME_KEYS = new Set(["version", "clues", "pendingQuestions"]);

function isTimestamp(value: unknown): value is string {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function hasGameplay(
    game: GameSnapshot & Record<string, unknown>,
    draft: Record<string, unknown> | null,
    activeWalk: Record<string, unknown> | null
): boolean {
    if (Array.isArray(game.clues) && game.clues.length > 0) return true;
    if (Array.isArray(game.pendingQuestions) && game.pendingQuestions.length > 0) return true;
    if (draft) return true;
    if (activeWalk) return true;
    return Object.keys(game).some((key) => !CORE_GAME_KEYS.has(key));
}

function earliestAnswer(clues: Clue[]): string | null {
    return clues.reduce<string | null>((earliest, clue) =>
        isTimestamp(clue.answeredAt) && (!earliest || Date.parse(clue.answeredAt) < Date.parse(earliest))
            ? clue.answeredAt
            : earliest, null);
}

/**
 * Snapshots the given game. Returns null when there is nothing worth keeping,
 * so starting the very first game does not create an empty archive row.
 */
export function archiveGame(
    game: GameSnapshot & Record<string, unknown>,
    remainingFraction: number | null,
    now: Date = new Date()
): GameArchive | null {
    const stored = loadSavedGameRecord();
    const draft = readStoredRecord(DRAFT_STORAGE_KEY);
    const activeWalk = readStoredRecord(ACTIVE_WALK_STORAGE_KEY);
    if (!hasGameplay(game, draft, activeWalk)) return null;

    const archivedAt = now.toISOString();
    const clues = Array.isArray(game.clues) ? game.clues : [];
    // Stored fields first so the live state wins, while fields that only
    // exist in the debounced save (for example a pending draft) survive.
    const archivedGame: Record<string, unknown> = {
        ...(stored ?? {}),
        ...game,
        version: saveVersionForWrite(stored),
    };
    if (!isFutureSaveVersion(archivedGame.version)) {
        stripLegacyPreferenceFields(archivedGame);
    }
    return {
        id: crypto.randomUUID(),
        archivedAt,
        startedAt: earliestAnswer(clues) ?? archivedAt,
        clueCount: clues.length,
        remainingFraction: remainingFraction === null
            ? null
            : Math.min(1, Math.max(0, remainingFraction)),
        game: archivedGame,
        draft,
        activeWalk,
    };
}

function isArchive(value: unknown): value is GameArchive {
    const archive = value as Partial<GameArchive> | null;
    return Boolean(
        archive &&
            typeof archive.id === "string" &&
            isTimestamp(archive.archivedAt) &&
            isTimestamp(archive.startedAt) &&
            typeof archive.clueCount === "number" &&
            Number.isInteger(archive.clueCount) &&
            (archive.remainingFraction === null ||
                (typeof archive.remainingFraction === "number" &&
                    Number.isFinite(archive.remainingFraction))) &&
            (archive.draft === undefined ||
                archive.draft === null ||
                (typeof archive.draft === "object" && !Array.isArray(archive.draft))) &&
            (archive.activeWalk === undefined ||
                archive.activeWalk === null ||
                (typeof archive.activeWalk === "object" && !Array.isArray(archive.activeWalk))) &&
            archive.game !== null &&
            typeof archive.game === "object" &&
            Array.isArray((archive.game as { clues?: unknown }).clues)
    );
}

function newestFirst(archives: GameArchive[]): GameArchive[] {
    return [...archives].sort(
        (a, b) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt)
    );
}

export function loadArchives(): GameArchive[] {
    const data = readStoredJson(ARCHIVES_STORAGE_KEY);
    return Array.isArray(data) ? newestFirst(data.filter(isArchive)) : [];
}

export function saveArchives(archives: GameArchive[]) {
    try {
        localStorage.setItem(ARCHIVES_STORAGE_KEY, JSON.stringify(newestFirst(archives)));
    } catch (error) {
        console.error("Failed to save past games:", error);
    }
}

export function appendArchive(archives: GameArchive[], archive: GameArchive): GameArchive[] {
    return newestFirst([...archives.filter(({ id }) => id !== archive.id), archive]);
}

export function deleteArchive(archives: GameArchive[], id: string): GameArchive[] {
    return archives.filter((archive) => archive.id !== id);
}

/** Writes an archived game back as the active game, ready for the next load. */
export function restoreGameSnapshot(archive: GameArchive): boolean {
    try {
        const raw = localStorage.getItem(GAME_STORAGE_KEY);
        const stored = loadSavedGameRecord();
        if (stored && isFutureSaveVersion(stored.version)) {
            console.error("Refusing to overwrite a saved game from a newer version.");
            return false;
        }
        if (isFutureSaveVersion(archive.game.version)) {
            console.error("Refusing to restore a saved game from a newer version.");
            return false;
        }
        if (raw && !stored) preserveRejectedSave(raw);
        const restoredGame = { ...archive.game };
        stripLegacyPreferenceFields(restoredGame);
        localStorage.setItem(GAME_STORAGE_KEY, JSON.stringify(restoredGame));
        if (archive.draft === null) localStorage.removeItem(DRAFT_STORAGE_KEY);
        else if (archive.draft !== undefined) {
            localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(archive.draft));
        }
        if (!archive.activeWalk) localStorage.removeItem(ACTIVE_WALK_STORAGE_KEY);
        else localStorage.setItem(ACTIVE_WALK_STORAGE_KEY, JSON.stringify(archive.activeWalk));
        return true;
    } catch (error) {
        console.error("Failed to restore the past game:", error);
        return false;
    }
}

/** Removes every record this device stores for the app. */
export function clearLocalData() {
    clearSavedGameRecord();
    clearDisplayPreferences();
    clearHiderLocation();
    clearAskHintDismissed();
    try {
        localStorage.removeItem(ARCHIVES_STORAGE_KEY);
        localStorage.removeItem(DRAFT_STORAGE_KEY);
        localStorage.removeItem(ACTIVE_WALK_STORAGE_KEY);
    } catch (error) {
        console.error("Failed to clear past games:", error);
    }
}

function twoDigits(value: number): string {
    return String(value).padStart(2, "0");
}

/** Absolute local date and time, matching the clue log's timestamp style. */
export function formatArchiveDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "Unknown date";
    return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ` +
        `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

const NO_AREA_FRACTION = 0;

/**
 * A zero share is not a small area: it means the recorded answers conflict.
 * Archives keep 0 rather than null for that state, so every archive surface can
 * report the conflict beside the percentage.
 */
export function isZeroAreaArchive(fraction: number | null): boolean {
    return fraction === NO_AREA_FRACTION;
}

export function formatArchiveRemaining(fraction: number | null): string {
    if (fraction === null) return "remaining area unknown";
    if (isZeroAreaArchive(fraction)) return "0.0% left · no possible area";
    return `${formatPercent(fraction)} left`;
}

export type ArchiveClueSummary = {
    id: string;
    label: string;
    /** The hider's words, so an archived clue reads like a live one. */
    answer: string;
};

/**
 * Read the archived clues back out of their opaque record. The game payload is
 * kept verbatim, so this is the one place that knows which fields a row needs.
 */
export function archiveClueSummaries(archive: GameArchive): ArchiveClueSummary[] {
    const stored = (archive.game as { clues?: unknown }).clues;
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((clue) => {
        const entry = clue as {
            id?: unknown;
            kind?: unknown;
            label?: unknown;
            answer?: unknown;
        };
        if (
            typeof entry.id !== "string" ||
            typeof entry.label !== "string" ||
            (entry.answer !== "keep" && entry.answer !== "exclude") ||
            !isQuestionKind(entry.kind)
        ) {
            return [];
        }
        return [{
            id: entry.id,
            label: entry.label,
            answer: replyLabel(entry.kind, entry.answer),
        }];
    });
}
