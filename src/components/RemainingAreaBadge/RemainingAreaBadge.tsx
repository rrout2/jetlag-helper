import { formatPercent } from "../../utils/percent";
import styles from "./RemainingAreaBadge.module.css";

export type RemainingAreaBadgeProps = {
    /** Fraction of the original playable area still possible, or null when unknown. */
    fraction: number | null;
    /** True when the enabled clues leave no possible area at all. */
    conflict: boolean;
    canFit: boolean;
    onFit: () => void;
    /** Opens the clue log on the answer that emptied the area. */
    onReview?: () => void;
    className?: string;
};

export function formatRemainingPercent(fraction: number): string {
    return formatPercent(fraction);
}

/**
 * Always-visible share of the original playable area. Tapping it fits every
 * remaining region; a conflict is reported instead of fitting empty geometry,
 * with Review clues as the way back to the recorded answers.
 */
export default function RemainingAreaBadge({
    fraction,
    conflict,
    canFit,
    onFit,
    onReview,
    className,
}: RemainingAreaBadgeProps) {
    if (!conflict && fraction === null) return null;

    const percent = conflict ? null : formatRemainingPercent(fraction as number);
    const label = conflict
        ? "No possible area remains"
        : `${percent} of the playable area remains. Fit all remaining regions.`;
    const rootClassName = className ? `${styles.stack} ${className}` : styles.stack;

    return (
        <div className={rootClassName}>
            <button
                type="button"
                className={conflict ? `${styles.badge} ${styles.conflict}` : styles.badge}
                aria-label={label}
                disabled={conflict || !canFit}
                onClick={onFit}
                data-testid="remaining-percent"
                data-conflict={conflict || undefined}
            >
                <strong>{conflict ? "No possible area" : percent}</strong>
                <span>
                    {conflict
                        ? "conflict"
                        : (
                            <>
                                <span className={styles.longCaption}>remaining · </span>fit
                            </>
                        )}
                </span>
            </button>
            {conflict && onReview && (
                <button
                    type="button"
                    className={styles.review}
                    onClick={onReview}
                    data-testid="conflict-review"
                >
                    Review clues
                </button>
            )}
        </div>
    );
}
