import { type MapStatusType } from "../../consts/mapLayers";
import LandmarkCategoryPicker from "./LandmarkCategoryPicker";
import styles from "./panel.module.css";

export type MatchingPanelProps = {
    /** The category this question is using; it is temporary, not a saved layer. */
    category: MapStatusType | null;
    onCategoryChange: (value: MapStatusType) => void;
};

export default function MatchingPanel({ category, onCategoryChange }: MatchingPanelProps) {
    return (
        <div data-testid="matching-panel">
            <p className={styles.direction}>
                Choose a category, then tap a landmark on the map to record the hider&rsquo;s
                answer.
            </p>
            <LandmarkCategoryPicker
                values={category === null ? [] : [category]}
                onToggle={onCategoryChange}
                testId="matching-category"
            />
            <p className={styles.hint}>
                {category === null
                    ? "No category selected yet."
                    : "Markers are showing. Tap the closest one to answer."}
            </p>
        </div>
    );
}
