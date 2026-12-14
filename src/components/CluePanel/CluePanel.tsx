import { useRef, useState, type Ref } from "react";
import { parseRadarRadius, type Clue, type CluePoint } from "../../utils/clues";
import styles from "./CluePanel.module.css";

export type CluePanelProps = {
    panelRef?: Ref<HTMLDivElement>;
    clues: readonly Clue[];
    conflictClueId: string | null;
    radarCenter: CluePoint | null;
    radarRadius: string;
    onRadarRadiusChange: (value: string) => void;
    canUseLocation: boolean;
    onUseLocation: () => void;
    onRadarPlacementChange: (placing: boolean) => void;
    onCancelRadar: () => void;
    onSaveRadar: (answer: Clue["answer"]) => void;
    editedRadar: RadarClue | null;
    onEditRadar: (clue: RadarClue) => void;
    onUpdateClue: (clue: Clue) => void;
    onRemoveClue: (id: string) => void;
    overlayVisible: boolean;
    onOverlayVisibleChange: (visible: boolean) => void;
    isPlacingRadar: boolean;
};

type RadarClue = Extract<Clue, { kind: "radar" }>;
type PanelView = "radar" | "clues";

const KINDS: Record<Clue["kind"], string> = {
    radar: "Radar", matching: "Match", thermometer: "Thermo", legacy: "Area",
};
const PRESETS = [[0.25, "¼"], [0.5, "½"], [1, "1"], [3, "3"], [5, "5"],
    [10, "10"], [25, "25"], [50, "50"], [100, "100"]] as const;

function coords(point: CluePoint): string {
    return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}
function clueName(clue: Clue, index: number): string {
    return clue.label.trim() || `${KINDS[clue.kind]} clue ${index + 1}`;
}
function answerText(clue: Clue, answer = clue.answer): string {
    if (clue.kind === "radar") return answer === "keep" ? "Inside" : "Outside";
    return answer === "keep" ? "Keep" : "Exclude";
}

function RadiusEdit({ clue, name, onUpdateClue }: {
    clue: RadarClue; name: string; onUpdateClue: (clue: Clue) => void;
}) {
    return (
        <label className={styles.radiusEdit}>
            Radius
            <input key={clue.id} className={styles.radiusInput} type="number"
                min="0" step="any" defaultValue={clue.radiusMiles}
                aria-label={`Radius in miles for ${name}`} data-testid="clue-radius"
                onChange={(event) => {
                    const next = parseRadarRadius(event.currentTarget.value);
                    if (next !== null && next !== clue.radiusMiles)
                        onUpdateClue({ ...clue, radiusMiles: next });
                }}
                onBlur={(event) => {
                    if (parseRadarRadius(event.currentTarget.value) === null)
                        event.currentTarget.value = String(clue.radiusMiles);
                }}
                onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
            />
            mi
        </label>
    );
}

export default function CluePanel(props: CluePanelProps) {
    const [view, setView] = useState<PanelView | null>(null);
    const customRadius = useRef<HTMLInputElement>(null);
    const radius = parseRadarRadius(props.radarRadius);
    const radiusError = props.radarRadius.trim() !== "" && radius === null;
    const canSave = props.radarCenter !== null && !props.isPlacingRadar && radius !== null;
    const selected = PRESETS.some(([preset]) => preset === radius) ? radius : null;
    const radarCount = props.clues.filter((clue) => clue.kind === "radar").length;

    function close() {
        if (view === "radar") props.onCancelRadar();
        setView(null);
    }
    function toggle(next: PanelView) {
        if (view === next) return close();
        if (view === "radar") props.onCancelRadar();
        setView(next);
    }
    function cancelPick() {
        if (props.isPlacingRadar) props.onRadarPlacementChange(false);
    }
    function useLocation() {
        if (!props.canUseLocation) return;
        cancelPick();
        props.onUseLocation();
    }
    function save(answer: Clue["answer"]) {
        if (canSave) { props.onSaveRadar(answer); setView("clues"); }
    }

    return (
        <div ref={props.panelRef} className={styles.root} data-testid="clue-panel">
            <div className={styles.toolbar} role="toolbar" aria-label="Clue tools" data-testid="clue-toolbar">
                {([["radar", "Radar", radarCount], ["clues", "Clues", props.clues.length]] as const).map(
                    ([key, label, count]) => (
                        <button key={key} type="button" className={view === key ? styles.active : undefined}
                            aria-expanded={view === key} onClick={() => toggle(key)}
                            data-testid={`clue-toolbar-${key}`}>
                            {label} <span className={styles.count}>{count}</span>
                        </button>
                    ))}
                <button type="button" role="switch" aria-checked={props.overlayVisible}
                    aria-label={`Remaining area overlay ${props.overlayVisible ? "on" : "off"}`}
                    onClick={() => props.onOverlayVisibleChange(!props.overlayVisible)}
                    data-testid="clue-toolbar-overlays">
                    Remaining area <span className={styles.state}>{props.overlayVisible ? "On" : "Off"}</span>
                </button>
            </div>

            {props.conflictClueId !== null && (
                <div className={styles.conflict} role="alert" data-testid="clue-conflict">
                    No area matches all active clues.
                </div>
            )}

            {view && (
                <section className={styles.panel} data-testid="clue-panel-body" data-panel-view={view}>
                    <header className={styles.head}>
                        <div>
                            <span className={styles.kicker}>
                                {view === "radar" ? (props.editedRadar ? "Edit Radar" : "Radar clue") :
                                    `${props.clues.length} ${props.clues.length === 1 ? "clue" : "clues"}`}
                            </span>
                            <strong>{view === "radar" ? "Center & radius" : "Clue log"}</strong>
                        </div>
                        <button type="button" className={styles.close} aria-label="Close clue panel"
                            onClick={close} data-testid="clue-panel-close">×</button>
                    </header>
                    <div className={styles.body}>
                        {view === "radar" ? (
                            <div data-testid="radar-form">
                                <div className={styles.center} data-testid="radar-center-status">
                                    <span>Center</span>
                                    {props.radarCenter ? (
                                        <span className={styles.coords}>
                                            {coords(props.radarCenter)} <em>lat, lng</em>
                                        </span>
                                    ) : <em>not pinned</em>}
                                </div>
                                <div className={styles.actions}>
                                    <button type="button" className={styles.button}
                                        aria-pressed={props.isPlacingRadar}
                                        onClick={() => props.onRadarPlacementChange(true)}
                                        data-testid="radar-pick-map">
                                        {props.isPlacingRadar ? "Pick on map…" : props.radarCenter ? "Re-pin" : "Pick on map"}
                                    </button>
                                    <button type="button" className={styles.button} disabled={!props.canUseLocation}
                                        onClick={useLocation} data-testid="radar-use-location">
                                        Use my location
                                    </button>
                                    {props.isPlacingRadar && (
                                        <button type="button" className={styles.text} onClick={cancelPick}
                                            data-testid="radar-cancel-pick">Cancel pick</button>
                                    )}
                                </div>
                                <p className={styles.direction} data-testid="radar-directions">
                                    {props.isPlacingRadar ? "Click the map to pin the center."
                                        : props.radarCenter ? "Center pinned. Check the radius before saving."
                                            : "Pick a center on the map or use your location."}
                                </p>
                                {!props.isPlacingRadar && (
                                    <>
                                        <span className={styles.label}>Radius · miles</span>
                                        <div className={styles.presets} role="group" aria-label="Radius presets"
                                            data-testid="radar-radius-presets">
                                            {PRESETS.map(([value, label]) => (
                                                <button key={value} type="button" className={selected === value ? styles.selected : undefined}
                                                    aria-pressed={selected === value}
                                                    aria-label={`${value} ${value === 1 ? "mile" : "miles"}`}
                                                    onClick={() => props.onRadarRadiusChange(String(value))}
                                                    data-testid="radar-radius-preset" data-preset-miles={value}>
                                                    {label}
                                                </button>
                                            ))}
                                            <button type="button" data-testid="radar-radius-custom"
                                                onClick={() => { customRadius.current?.focus(); customRadius.current?.select(); }}>
                                                Custom
                                            </button>
                                        </div>
                                        <div className={styles.custom}>
                                            <label htmlFor="clue-radar-radius">Custom</label>
                                            <input id="clue-radar-radius" ref={customRadius} type="number" min="0" step="any"
                                                inputMode="decimal" value={props.radarRadius}
                                                aria-invalid={radiusError || undefined}
                                                onChange={(event) => props.onRadarRadiusChange(event.target.value)}
                                                data-testid="radar-radius" />
                                            <span aria-hidden>mi</span>
                                            {props.radarRadius !== "" && (
                                                <button type="button" className={styles.text}
                                                    onClick={() => props.onRadarRadiusChange("")}
                                                    data-testid="radar-clear-radius">Clear</button>
                                            )}
                                        </div>
                                        <p className={radiusError ? styles.error : styles.hint} aria-live="polite"
                                            data-testid={radiusError ? "radar-radius-error" : "radar-radius-hint"}>
                                            {radiusError ? "Enter a positive number of miles."
                                                : radius === null ? "Choose a preset or enter custom miles."
                                                    : props.radarCenter === null ? "Pin a center."
                                                        : `${radius} mi · preview on map.`}
                                        </p>
                                        {props.editedRadar ? (
                                            <div className={styles.answers}>
                                                <button type="button" disabled={!canSave}
                                                    onClick={() => props.editedRadar && save(props.editedRadar.answer)}
                                                    data-testid="radar-save-edits">Save changes</button>
                                            </div>
                                        ) : (
                                            <div className={styles.answers} role="group" aria-label="Keep which side?">
                                                {([["keep", "Inside"], ["exclude", "Outside"]] as const).map(([answer, label]) => (
                                                    <button key={answer} type="button" disabled={!canSave} onClick={() => save(answer)}
                                                        data-testid={`radar-save-${label.toLowerCase()}`}>
                                                        <span>Keep</span><strong>{label}</strong>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </>
                                )}
                                <div className={styles.footer}>
                                    <button type="button" className={styles.text} onClick={close}
                                        data-testid="radar-cancel">Cancel</button>
                                </div>
                            </div>
                        ) : props.clues.length === 0 ? (
                            <p className={styles.empty} data-testid="clue-empty">
                                No clues yet. Radar and map clues appear here.
                            </p>
                        ) : (
                            <ul className={styles.list} data-testid="clue-list">
                                {props.clues.map((clue, index) => {
                                    const name = clueName(clue, index);
                                    const answer = answerText(clue);
                                    const next = clue.answer === "keep" ? "exclude" : "keep";
                                    return (
                                        <li key={clue.id} className={clue.enabled ? styles.row : `${styles.row} ${styles.rowOff}`}
                                            data-clue-id={clue.id} data-clue-kind={clue.kind}
                                            data-enabled={clue.enabled ? "true" : "false"} data-testid="clue-row">
                                            <div className={styles.rowTop}>
                                                <span className={styles.kind}>{KINDS[clue.kind]}</span>
                                                <span className={styles.name} data-testid="clue-label">{name}</span>
                                                <button type="button" className={styles.answerToggle} title="Reverse answer"
                                                    aria-label={`Answer: ${answer}. Reverse to ${answerText(clue, next)}.`}
                                                    onClick={() => props.onUpdateClue({ ...clue, answer: next })}
                                                    data-testid="clue-answer-toggle">
                                                    {answer} <span aria-hidden>↺</span>
                                                </button>
                                            </div>
                                            {clue.id === props.conflictClueId && (
                                                <p className={styles.error} data-testid="clue-conflict-cause">
                                                    No area remains after this clue.
                                                </p>
                                            )}
                                            <div className={styles.tools}>
                                                {clue.kind === "radar" && (
                                                    <RadiusEdit clue={clue} name={name} onUpdateClue={props.onUpdateClue} />
                                                )}
                                                <button type="button" role="switch" className={styles.switch}
                                                    aria-checked={clue.enabled}
                                                    aria-label={`${clue.enabled ? "Disable" : "Enable"} ${name}`}
                                                    onClick={() => props.onUpdateClue({ ...clue, enabled: !clue.enabled })}
                                                    data-testid="clue-enabled">
                                                    {clue.enabled ? "On" : "Off"}
                                                </button>
                                                <button type="button" className={styles.text}
                                                    onClick={() => props.onRemoveClue(clue.id)}
                                                    aria-label={`Remove ${name}`} data-testid="clue-remove">
                                                    Remove
                                                </button>
                                            </div>
                                            {clue.kind === "radar" && (
                                                <div className={styles.rowMeta}>
                                                    <span className={styles.coords}>
                                                        {coords(clue.center)} <em>lat, lng</em>
                                                    </span>
                                                    <button type="button" className={styles.text}
                                                        onClick={() => { props.onEditRadar(clue); setView("radar"); }}
                                                        data-testid="clue-edit-center">Edit center</button>
                                                </div>
                                            )}
                                            {clue.kind !== "radar" && clue.location && (
                                                <div className={styles.rowMeta}>
                                                    <span>{clue.location.label}</span>
                                                    <span className={styles.coords}>{coords(clue.location.point)}</span>
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </section>
            )}
        </div>
    );
}
