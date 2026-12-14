import { LANDMARK_LAYERS, type MapStatusType } from "../../consts/mapLayers";
import styles from "./panel.module.css";

export type LandmarkCategoryOption = {
    value: MapStatusType;
    label: string;
};

export type LandmarkCategoryPickerProps = {
    values: readonly MapStatusType[];
    onToggle: (value: MapStatusType) => void;
    testId: string;
    options?: readonly LandmarkCategoryOption[];
    id?: string;
};

/** Category grid shared by Matching (one active) and Layers (several active). */
export default function LandmarkCategoryPicker({
    values,
    onToggle,
    testId,
    options = LANDMARK_LAYERS,
    id,
}: LandmarkCategoryPickerProps) {
    return (
        <div
            id={id}
            className={styles.categories}
            role="group"
            aria-label="Landmark category"
        >
            {options.map(({ value: option, label }) => {
                const selected = values.includes(option);
                return (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onToggle(option)}
                        data-testid={testId}
                        data-category={option}
                    >
                        {label}
                    </button>
                );
            })}
        </div>
    );
}
