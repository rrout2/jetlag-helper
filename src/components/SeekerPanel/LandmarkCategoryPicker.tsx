import { LANDMARK_LAYERS, type MapStatusType } from "../../consts/mapLayers";
import styles from "./panel.module.css";

export type LandmarkCategoryPickerProps = {
    value: MapStatusType;
    onChange: (value: MapStatusType) => void;
    testId: string;
};

export default function LandmarkCategoryPicker({
    value,
    onChange,
    testId,
}: LandmarkCategoryPickerProps) {
    return (
        <div className={styles.categories} role="group" aria-label="Landmark category">
            {LANDMARK_LAYERS.map(({ value: option, label }) => (
                <button
                    key={option}
                    type="button"
                    className={option === value ? styles.selected : undefined}
                    aria-pressed={option === value}
                    onClick={() => onChange(option)}
                    data-testid={testId}
                    data-category={option}
                >
                    {label}
                </button>
            ))}
        </div>
    );
}
