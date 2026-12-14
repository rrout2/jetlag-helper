import styles from "./panel.module.css";

export type ThermometerPanelProps = {
    distance: number;
    onDistanceChange: (distance: number) => void;
    isPlacing: boolean;
    onTogglePlacement: () => void;
    pairs: ReadonlyArray<{ id: string }>;
    onRemove: (id: string) => void;
};

const DISTANCES: ReadonlyArray<{ miles: number; label: string }> = [
    { miles: 0.5, label: "½ mi" },
    { miles: 1, label: "1 mi" },
    { miles: 2, label: "2 mi" },
    { miles: 0, label: "Custom" },
];

export default function ThermometerPanel({
    distance,
    onDistanceChange,
    isPlacing,
    onTogglePlacement,
    pairs,
    onRemove,
}: ThermometerPanelProps) {
    return (
        <div data-testid="thermometer-panel">
            <p className={styles.direction}>
                {isPlacing
                    ? "Tap the map to place the start, then the finish."
                    : "Pick a distance, add a walk, then place both endpoints on the map."}
            </p>
            <span className={styles.label}>Distance</span>
            <div className={styles.presets} role="group" aria-label="Thermometer distance">
                {DISTANCES.map(({ miles, label }) => (
                    <button
                        key={miles}
                        type="button"
                        className={distance === miles ? styles.selected : undefined}
                        aria-pressed={distance === miles}
                        onClick={() => onDistanceChange(miles)}
                        data-testid="thermometer-distance"
                        data-miles={miles}
                    >
                        {label}
                    </button>
                ))}
            </div>
            <div className={styles.actions}>
                <button
                    type="button"
                    className={styles.button}
                    aria-pressed={isPlacing}
                    onClick={onTogglePlacement}
                    data-testid="thermometer-add"
                >
                    {isPlacing ? "Adding…" : "Add walk"}
                </button>
            </div>
            {pairs.length > 0 && (
                <div className={styles.chips}>
                    {pairs.map((pair, index) => (
                        <span key={pair.id} className={styles.chip} data-testid="thermometer-chip">
                            T{index + 1}
                            <button
                                type="button"
                                aria-label={`Remove T${index + 1}`}
                                onClick={() => onRemove(pair.id)}
                                data-testid="thermometer-chip-remove"
                            >
                                ×
                            </button>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
}
