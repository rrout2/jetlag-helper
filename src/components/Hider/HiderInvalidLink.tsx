import { UNREADABLE_QUESTION_LINK_MESSAGE } from "../../utils/shareLinks";
import styles from "./Hider.module.css";

/**
 * Recoverable state for a recognized `#question` route whose payload cannot
 * be read. It is deliberately independent of the Seeker app and its data.
 */
export default function HiderInvalidLink() {
    return (
        <main className={styles.invalidPage} data-testid="hider-invalid-link">
            <section className={styles.invalidPanel} role="alert">
                <span className={styles.invalidKicker}>Hider · Question link</span>
                <h1>{UNREADABLE_QUESTION_LINK_MESSAGE}</h1>
                <p>
                    Return to your text conversation to answer from the readable
                    question, or ask the Seeker to resend the link.
                </p>
                <button
                    type="button"
                    className={styles.invalidAction}
                    onClick={() => window.history.back()}
                    data-testid="hider-invalid-back"
                >
                    Back to text conversation
                </button>
            </section>
        </main>
    );
}
