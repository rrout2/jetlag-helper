import type { ReactNode } from "react";
import { Button, Divider } from "@mui/material";
import {
    archiveClueSummaries,
    formatArchiveDate,
    formatArchiveRemaining,
    isZeroAreaArchive,
    type GameArchive,
} from "../../utils/gameArchives";
import { MAP_STYLE_OPTIONS, type MapStyleId } from "../../utils/mapStyles";
import ConfirmDialog from "../ConfirmDialog/ConfirmDialog";
import SettingsSwitch from "./SettingsSwitch";
import styles from "./SettingsPanel.module.css";

export type SettingsPanelProps = {
    layers: ReactNode;
    isDarkMode: boolean;
    onToggleDarkMode: () => void;
    mapStyle: MapStyleId;
    onMapStyleChange: (style: MapStyleId) => void;
    archives: readonly GameArchive[];
    viewedArchiveId: string | null;
    onToggleArchive: (id: string) => void;
    onRestoreArchive: (archive: GameArchive) => void;
    pendingDeleteArchive: GameArchive | null;
    onRequestDeleteArchive: (id: string) => void;
    onCancelDeleteArchive: () => void;
    onConfirmDeleteArchive: () => void;
    onStartNewGame: () => void;
    clearDataOpen: boolean;
    onRequestClearData: () => void;
    onCancelClearData: () => void;
    onConfirmClearData: () => void;
};

function ArchiveRow({
    archive,
    expanded,
    onToggle,
    onRestore,
    onDelete,
}: {
    archive: GameArchive;
    expanded: boolean;
    onToggle: () => void;
    onRestore: () => void;
    onDelete: () => void;
}) {
    const archivedClues = archiveClueSummaries(archive);
    const remaining = formatArchiveRemaining(archive.remainingFraction);
    return (
        <div
            className={styles.archiveRow}
            data-testid="archive-row"
            data-archive-id={archive.id}
            data-clue-count={archive.clueCount}
            data-remaining={remaining}
            data-remaining-conflict={
                isZeroAreaArchive(archive.remainingFraction) ? "true" : undefined
            }
            data-started-at={formatArchiveDate(archive.startedAt)}
        >
            <button
                type="button"
                className={styles.archiveSummary}
                data-testid="archive-view"
                aria-expanded={expanded}
                onClick={onToggle}
            >
                <span>
                    {formatArchiveDate(archive.startedAt)}
                </span>
                <span className={styles.archiveMeta}>
                    {archive.clueCount}{" "}
                    {archive.clueCount === 1 ? "clue" : "clues"} · {remaining}
                </span>
            </button>
            {expanded && (
                <div className={styles.archiveDetails} data-testid="archive-details">
                    {archivedClues.length === 0 && (
                        <span>No questions recorded</span>
                    )}
                    {archivedClues.map((clue) => (
                        <span key={clue.id}>
                            {clue.label} — {clue.answer}
                        </span>
                    ))}
                </div>
            )}
            <div className={styles.archiveActions}>
                <Button size="small" data-testid="archive-restore" onClick={onRestore}>
                    Restore
                </Button>
                <Button
                    size="small"
                    color="error"
                    className={styles.danger}
                    data-testid="archive-delete"
                    onClick={onDelete}
                >
                    Delete
                </Button>
            </div>
        </div>
    );
}

/**
 * Settings → Layers, Appearance, Game and Data. Dark mode and the basemap are separate
 * choices: either can change without disturbing the other. Past games can be
 * viewed without replacing the active one, and local data clears after an
 * explicit confirmation.
 */
export default function SettingsPanel({
    layers,
    isDarkMode,
    onToggleDarkMode,
    mapStyle,
    onMapStyleChange,
    archives,
    viewedArchiveId,
    onToggleArchive,
    onRestoreArchive,
    pendingDeleteArchive,
    onRequestDeleteArchive,
    onCancelDeleteArchive,
    onConfirmDeleteArchive,
    onStartNewGame,
    clearDataOpen,
    onRequestClearData,
    onCancelClearData,
    onConfirmClearData,
}: SettingsPanelProps) {
    const pendingArchiveClues = pendingDeleteArchive?.clueCount ?? 0;
    return (
        <>
            <div className={styles.settingsContent} data-testid="settings-panel">
                <section className={styles.settingsGroup} aria-labelledby="settings-layers">
                    <h3 id="settings-layers" className={styles.sectionLabel}>Layers</h3>
                    {layers}
                </section>

                <Divider />
                <div className={styles.settingsGroup} data-testid="settings-appearance">
                    <h3 className={styles.sectionLabel}>Appearance</h3>
                    <SettingsSwitch
                        label="Dark Mode"
                        checked={isDarkMode}
                        onChange={onToggleDarkMode}
                        testId="settings-dark-mode"
                    />
                    <label className={styles.styleRow}>
                        Map style
                        <select
                            className={styles.styleSelect}
                            data-testid="settings-map-style"
                            aria-label="Map style"
                            value={mapStyle}
                            onChange={(event) =>
                                onMapStyleChange(event.currentTarget.value as MapStyleId)
                            }
                        >
                            {MAP_STYLE_OPTIONS.map((style) => (
                                <option key={style.id} value={style.id}>
                                    {style.label}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>

                <Divider />

                <div className={`${styles.settingsGroup} ${styles.settingsActions}`} data-testid="settings-game">
                    <h3 className={styles.sectionLabel}>Game</h3>
                    <Button
                        size="small"
                        className={styles.primary}
                        data-testid="settings-new-game"
                        onClick={onStartNewGame}
                    >
                        Start new game
                    </Button>
                    <span className={styles.archiveHeading}>Past games</span>
                    {archives.length === 0 && (
                        <span className={styles.archiveEmpty} data-testid="archive-empty">
                            No past games yet
                        </span>
                    )}
                    {archives.map((archive) => (
                        <ArchiveRow
                            key={archive.id}
                            archive={archive}
                            expanded={viewedArchiveId === archive.id}
                            onToggle={() => onToggleArchive(archive.id)}
                            onRestore={() => onRestoreArchive(archive)}
                            onDelete={() => onRequestDeleteArchive(archive.id)}
                        />
                    ))}
                </div>

                <Divider />

                <div className={`${styles.settingsGroup} ${styles.settingsActions}`} data-testid="settings-data">
                    <h3 className={styles.sectionLabel}>Data</h3>
                    <Button
                        size="small"
                        color="error"
                        className={styles.danger}
                        variant="outlined"
                        data-testid="settings-clear-data"
                        onClick={onRequestClearData}
                    >
                        Clear local data
                    </Button>
                </div>
            </div>
            <ConfirmDialog
                open={pendingDeleteArchive !== null}
                title="Delete past game?"
                message={pendingDeleteArchive === null
                    ? ""
                    : `Deletes the past game from ${formatArchiveDate(pendingDeleteArchive.startedAt)} with ${pendingArchiveClues} ${pendingArchiveClues === 1 ? "clue" : "clues"}. This cannot be undone.`}
                confirmLabel="Delete"
                cancelTestId="archive-delete-cancel"
                confirmTestId="archive-delete-confirm"
                dialogTestId="archive-delete-dialog"
                onCancel={onCancelDeleteArchive}
                onConfirm={onConfirmDeleteArchive}
            />
            <ConfirmDialog
                open={clearDataOpen}
                title="Clear local data?"
                message="Removes the active game, past games, display preferences and private Hider location from this device."
                confirmLabel="Clear"
                cancelTestId="clear-data-cancel"
                confirmTestId="clear-data-confirm"
                dialogTestId="clear-data-dialog"
                onCancel={onCancelClearData}
                onConfirm={onConfirmClearData}
            />
        </>
    );
}
