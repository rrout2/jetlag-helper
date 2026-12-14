import { MapStatus, type MapStatusType } from "../../consts/mapLayers";
import LandmarkCategoryPicker from "./LandmarkCategoryPicker";
import styles from "./panel.module.css";

export type LayersPanelProps = {
    overlayVisible: boolean;
    onOverlayVisibleChange: (visible: boolean) => void;
    mapStatus: MapStatusType;
    onMapStatusChange: (value: MapStatusType) => void;
};

export default function LayersPanel({
    overlayVisible,
    onOverlayVisibleChange,
    mapStatus,
    onMapStatusChange,
}: LayersPanelProps) {
    return (
        <div data-testid="layers-panel">
            <button
                type="button"
                role="switch"
                className={styles.button}
                aria-checked={overlayVisible}
                aria-label={`Remaining area overlay ${overlayVisible ? "on" : "off"}`}
                onClick={() => onOverlayVisibleChange(!overlayVisible)}
                data-testid="layers-overlay"
            >
                Remaining area <span>{overlayVisible ? "On" : "Off"}</span>
            </button>
            <span className={styles.label}>Landmark layer</span>
            <LandmarkCategoryPicker
                value={mapStatus}
                onChange={onMapStatusChange}
                testId="layers-category"
            />
            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.text}
                    disabled={mapStatus === MapStatus.NONE}
                    onClick={() => onMapStatusChange(MapStatus.NONE)}
                    data-testid="layers-clear"
                >
                    Clear landmark layers
                </button>
            </div>
        </div>
    );
}
