import styles from "./MapCrosshair.module.css";

/** Phone placement aid: the map pans under a fixed crosshair the seeker confirms. */
export default function MapCrosshair({ testId = "radar-crosshair" }: { testId?: string }) {
    return (
        <div className={styles.crosshair} data-testid={testId} aria-hidden>
            <span className={styles.ring} />
        </div>
    );
}
