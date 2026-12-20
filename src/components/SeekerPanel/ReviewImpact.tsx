import type { OutcomePreview } from "../../utils/questionOutcome";
import { useNarrowViewport } from "../../utils/pointPlacement";
import { describeAnswerImpact } from "../../utils/answerImpact";
import ReviewIcon from "./ReviewIcon";
import styles from "./Review.module.css";

export type ReviewImpactProps = {
    outcome: OutcomePreview | null;
    /** Test id prefix so each surface exposes its own impact details. */
    testIdPrefix: string;
};

/** The actual map effect of an answer before the Seeker records it. */
export default function ReviewImpact({ outcome, testIdPrefix }: ReviewImpactProps) {
    const narrow = useNarrowViewport();
    const { conflict, impact, remaining } = describeAnswerImpact(outcome);
    return (
        <div
            className={styles.impact}
            role="status"
            aria-live="polite"
            data-testid={`${testIdPrefix}-impact-summary`}
            data-conflict={conflict || undefined}
        >
            <ReviewIcon name="map" />
            <div className={styles.impactBody}>
                {!narrow && <span className={styles.cardLabel}>Map effect</span>}
                <strong
                    className={styles.impactStrong}
                    data-testid={`${testIdPrefix}-impact`}
                >
                    {impact}
                </strong>
                <span
                    className={styles.impactMeta}
                    data-testid={`${testIdPrefix}-remaining`}
                >
                    {remaining}
                </span>
            </div>
        </div>
    );
}
