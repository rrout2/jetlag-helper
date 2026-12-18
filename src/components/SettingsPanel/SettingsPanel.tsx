import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    FormControlLabel,
    Popover,
    Switch,
} from "@mui/material";
import {
    archiveClueSummaries,
    formatArchiveDate,
    formatArchiveRemaining,
    isZeroAreaArchive,
    type GameArchive,
} from "../../utils/gameArchives";
import { MAP_STYLE_OPTIONS, type MapStyleId } from "../../utils/mapStyles";
import styles from "./SettingsPanel.module.css";

export type SettingsPanelProps = {
    anchorEl: HTMLElement | null;
    onClose: () => void;
    isDarkMode: boolean;
    onToggleDarkMode: () => void;
    mapStyle: MapStyleId;
    onMapStyleChange: (style: MapStyleId) => void;
    archives: readonly GameArchive[];
    viewedArchiveId: string | null;
    onToggleArchive: (id: string) => void;
    onRestoreArchive: (archive: GameArchive) => void;
    onDeleteArchive: (id: string) => void;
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
 * Settings → Appearance, Game and Data. Dark mode and the basemap are separate
 * choices: either can change without disturbing the other. Past games can be
 * viewed without replacing the active one, and local data clears after an
 * explicit confirmation.
 */
export default function SettingsPanel({
    anchorEl,
    onClose,
    isDarkMode,
    onToggleDarkMode,
    mapStyle,
    onMapStyleChange,
    archives,
    viewedArchiveId,
    onToggleArchive,
    onRestoreArchive,
    onDeleteArchive,
    onStartNewGame,
    clearDataOpen,
    onRequestClearData,
    onCancelClearData,
    onConfirmClearData,
}: SettingsPanelProps) {
    return (
        <>
            <Popover
                open={Boolean(anchorEl)}
                anchorEl={anchorEl}
                onClose={onClose}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
                slotProps={{
                    paper: {
                        className: `${styles.panel} ${styles.popover}`,
                    },
                }}
            >
                <div className={styles.settingsContent} data-testid="settings-panel">
                    <div className={styles.settingsGroup} data-testid="settings-appearance">
                        <span className={styles.sectionLabel}>Appearance</span>
                        <FormControlLabel
                            control={
                                <Switch
                                    size="small"
                                    checked={isDarkMode}
                                    onChange={onToggleDarkMode}
                                />
                            }
                            label="Dark Mode"
                            labelPlacement="end"
                            className={styles.switchLabel}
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

                    <div className={styles.settingsGroup} data-testid="settings-game">
                        <span className={styles.sectionLabel}>Game</span>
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
                                onDelete={() => onDeleteArchive(archive.id)}
                            />
                        ))}
                    </div>

                    <Divider />

                    <div className={styles.settingsGroup} data-testid="settings-data">
                        <span className={styles.sectionLabel}>Data</span>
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
            </Popover>
            <Dialog
                open={clearDataOpen}
                onClose={onCancelClearData}
                slotProps={{ paper: { className: styles.panel } }}
            >
                <DialogTitle>Clear local data?</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        Removes the active game, past games, display preferences and
                        private Hider location from this device.
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button data-testid="clear-data-cancel" onClick={onCancelClearData}>
                        Cancel
                    </Button>
                    <Button
                        data-testid="clear-data-confirm"
                        color="error"
                        className={styles.danger}
                        variant="contained"
                        onClick={onConfirmClearData}
                    >
                        Clear
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
