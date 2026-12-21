import type { PwaUpdateRecovery } from "../../hooks/usePwaUpdate";
import styles from "./PwaUpdatePrompt.module.css";

export type PwaUpdatePromptProps = {
    visible: boolean;
    updating: boolean;
    error?: string | null;
    recovery?: PwaUpdateRecovery | null;
    onUpdate: () => void;
    onDefer: () => void;
    onReload?: () => void;
};

/**
 * Unobtrusive update notice shared by the Seeker and Hider routes. It keeps
 * the map usable and only reloads after an explicit Update choice.
 */
export default function PwaUpdatePrompt({
    visible,
    updating,
    error,
    recovery,
    onUpdate,
    onDefer,
    onReload,
}: PwaUpdatePromptProps) {
    if (!visible) return null;
    const canReload = recovery === "reload" && onReload;

    return (
        <div
            className={styles.prompt}
            role="status"
            aria-live="polite"
            data-testid="pwa-update-prompt"
            data-updating={updating || undefined}
        >
            <div className={styles.text}>
                <strong>Update available</strong>
                <span>
                    {error ??
                        (updating
                            ? "Reloading to finish the update."
                            : "A new version is ready.")}
                </span>
            </div>
            <div className={styles.actions}>
                <button
                    type="button"
                    className={styles.update}
                    onClick={canReload ? onReload : onUpdate}
                    disabled={updating}
                    data-testid="pwa-update-accept"
                >
                    {updating
                        ? "Updating…"
                        : canReload
                          ? "Reload"
                          : recovery === "retry"
                            ? "Try again"
                            : "Update"}
                </button>
                <button
                    type="button"
                    className={styles.later}
                    onClick={onDefer}
                    disabled={updating}
                    aria-label="Defer update"
                    data-testid="pwa-update-defer"
                >
                    Later
                </button>
            </div>
        </div>
    );
}
