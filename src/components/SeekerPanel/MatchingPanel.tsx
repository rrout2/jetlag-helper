import { MapStatus, type MapStatusType } from "../../consts/mapLayers";
import LandmarkCategoryPicker from "./LandmarkCategoryPicker";
import styles from "./panel.module.css";

export type MatchingPanelProps = {
    mapStatus: MapStatusType;
    onMapStatusChange: (value: MapStatusType) => void;
};

export default function MatchingPanel({ mapStatus, onMapStatusChange }: MatchingPanelProps) {
    return (
        <div data-testid="matching-panel">
            <p className={styles.direction}>
                Choose a category, then tap a landmark on the map to record the hider&rsquo;s
                answer.
            </p>
            <LandmarkCategoryPicker
                value={mapStatus}
                onChange={onMapStatusChange}
                testId="matching-category"
            />
            <p className={styles.hint}>
                {mapStatus === MapStatus.NONE
                    ? "No category selected yet."
                    : "Markers are showing. Tap the closest one to answer."}
            </p>
        </div>
    );
}
