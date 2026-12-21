import { MapStatus, type MapStatusType } from "../../consts/mapLayers";
import type { LandmarkLayer } from "../../utils/landmarkLayers";
import LandmarkCategoryPicker from "./LandmarkCategoryPicker";
import styles from "./panel.module.css";
import reviewStyles from "./Review.module.css";

export type LayersPanelProps = {
    overlayVisible: boolean;
    onOverlayVisibleChange: (visible: boolean) => void;
    clueBoundariesVisible: boolean;
    onClueBoundariesVisibleChange: (visible: boolean) => void;
    landmarkLayers: readonly LandmarkLayer[];
    onToggleLandmarkLayer: (layer: LandmarkLayer) => void;
    onClearLandmarkLayers: () => void;
};

export default function LayersPanel({
    overlayVisible,
    onOverlayVisibleChange,
    clueBoundariesVisible,
    onClueBoundariesVisibleChange,
    landmarkLayers,
    onToggleLandmarkLayer,
    onClearLandmarkLayers,
}: LayersPanelProps) {
    return (
        <div className={reviewStyles.layers} data-testid="layers-panel">
            <button
                type="button"
                role="switch"
                className={`${styles.button} ${reviewStyles.layerSwitch}`}
                aria-checked={overlayVisible}
                aria-label={`Remaining area overlay ${overlayVisible ? "on" : "off"}`}
                onClick={() => onOverlayVisibleChange(!overlayVisible)}
                data-testid="layers-overlay"
            >
                Remaining area <span>{overlayVisible ? "On" : "Off"}</span>
            </button>
            <button
                type="button"
                role="switch"
                className={`${styles.button} ${reviewStyles.layerSwitch}`}
                aria-checked={clueBoundariesVisible}
                aria-label={`Clue boundaries ${clueBoundariesVisible ? "on" : "off"}`}
                onClick={() => onClueBoundariesVisibleChange(!clueBoundariesVisible)}
                data-testid="layers-boundaries"
            >
                Clue boundaries <span>{clueBoundariesVisible ? "On" : "Off"}</span>
            </button>
            <span className={styles.label}>Landmark layers</span>
            <LandmarkCategoryPicker
                values={landmarkLayers}
                onToggle={(value: MapStatusType) => {
                    if (value !== MapStatus.NONE) onToggleLandmarkLayer(value as LandmarkLayer);
                }}
                testId="layers-category"
            />
            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.text}
                    disabled={landmarkLayers.length === 0}
                    onClick={onClearLandmarkLayers}
                    data-testid="layers-clear"
                >
                    Clear landmark layers
                </button>
            </div>
        </div>
    );
}
