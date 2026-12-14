import styles from "./MapCrosshair.module.css";

export type CrosshairCenter = { x: number; y: number };

/** Phone placement aid: the map pans under a fixed crosshair the seeker confirms. */
export default function MapCrosshair({
    testId = "radar-crosshair",
    center = null,
}: {
    testId?: string;
    center?: CrosshairCenter | null;
}) {
    return (
        <div
            className={styles.crosshair}
            style={center ? { left: center.x, top: center.y } : undefined}
            data-testid={testId}
            aria-hidden
        >
            <span className={styles.ring} />
        </div>
    );
}
