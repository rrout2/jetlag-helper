import { useLayoutEffect, useRef } from "react";
import styles from "./GuidedStep.module.css";

type Props = {
    steps: string[];
    current: number;
    onStep: (index: number) => void;
    prompt: string;
};

export function GuidedStep({ steps, current, onStep, prompt }: Props) {
    const heading = useRef<HTMLHeadingElement>(null);
    const previous = useRef(current);
    useLayoutEffect(() => {
        if (previous.current === current) return;
        previous.current = current;
        heading.current?.focus({ preventScroll: true });
        heading.current?.parentElement?.scrollIntoView({ block: "nearest" });
    }, [current]);

    return (
        <div className={styles.guide}>
            <ol className={styles.steps} aria-label="Progress">
                {steps.map((label, index) => (
                    <li key={index} aria-current={index === current ? "step" : undefined}>
                        {index < current ? (
                            <button type="button" onClick={() => onStep(index)} aria-label={`Edit ${label}`}>
                                <span aria-hidden="true">✓ </span>{label}
                            </button>
                        ) : <span>{label}</span>}
                    </li>
                ))}
            </ol>
            <h3 ref={heading} tabIndex={-1} aria-live="polite">
                <span>{current + 1}/{steps.length}</span>{prompt}
            </h3>
        </div>
    );
}
