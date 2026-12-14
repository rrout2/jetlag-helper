import { LANDMARK_LAYERS, type MapStatusType } from "../../consts/mapLayers";
import styles from "./panel.module.css";

export type LandmarkCategoryPickerProps = {
    values: readonly MapStatusType[];
    onToggle: (value: MapStatusType) => void;
    /** Categories this surface does not offer yet, such as Districts early. */
    exclude?: readonly MapStatusType[];
    testId: string;
};

/** Category grid shared by Matching (one active) and Layers (several active). */
export default function LandmarkCategoryPicker({
    values,
    onToggle,
    exclude = [],
    testId,
}: LandmarkCategoryPickerProps) {
    const options = LANDMARK_LAYERS.filter(({ value }) => !exclude.includes(value));
    return (
        <div className={styles.categories} role="group" aria-label="Landmark category">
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
