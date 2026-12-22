import { useLayoutEffect, useRef } from "react";
import PanelIcon from "./PanelIcon";
import styles from "./GuidedStep.module.css";

type Props = {
    steps: string[];
    current: number;
    onStep: (index: number) => void;
    prompt: string;
    /** Tiny phones keep the trail and prompt in one row to preserve map space. */
    inline?: boolean;
};

export function GuidedStep({
    steps,
    current,
    onStep,
    prompt,
    inline = false,
}: Props) {
    const heading = useRef<HTMLHeadingElement>(null);
    const previous = useRef(current);
    useLayoutEffect(() => {
        if (previous.current === current) return;
        previous.current = current;
        heading.current?.focus({ preventScroll: true });
        heading.current?.parentElement?.parentElement?.scrollIntoView({ block: "nearest" });
    }, [current]);

    const compact = steps.length > 4;
    const guideClassName = inline ? `${styles.guide} ${styles.guideInline}` : styles.guide;
    return (
        <div className={guideClassName}>
            <ol className={compact ? styles.segments : styles.steps} aria-label="Progress">
                {steps.map((label, index) => (
                    <li key={index} aria-current={index === current ? "step" : undefined}>
                        {compact ? (
                            <span aria-label={label} />
                        ) : index < current ? (
                            <button type="button" onClick={() => onStep(index)} aria-label={`Edit ${label}`}>
                                <span aria-hidden="true">✓ </span>{label}
                            </button>
                        ) : <span>{label}</span>}
                    </li>
                ))}
            </ol>
            <div className={styles.prompt}>
                {compact && current > 0 && (
                    <button type="button" onClick={() => onStep(current - 1)}
                        aria-label={`Back to ${steps[current - 1]}`}>
                        <PanelIcon name="back" />
                    </button>
                )}
                <h3 ref={heading} tabIndex={-1} aria-live="polite">
                    <span>{current + 1}/{steps.length}</span>{prompt}
                </h3>
            </div>
        </div>
    );
}
