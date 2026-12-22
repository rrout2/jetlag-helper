/**
 * Colors and layer ids shared by the map components. They are not theme
 * values: the overlay must read the same way in light and dark mode, and the
 * journey harness checks the rendered overlay color.
 */

export const REMAINING_AREA_COLOR = "#168579";
export const SUPERVISOR_DISTRICT_COLOR = "rgba(0, 0, 0, 0.87)";
export const ELIMINATED_AREA_COLOR = "#0b0f12";
export const REMOVED_AREA_OPACITY = 0.5;
export const RADAR_COLOR = "#d88a27";
export const THERMOMETER_START_COLOR = "#2f6fdf";
export const THERMOMETER_FINISH_COLOR = "#d8382f";
export const OUTCOME_COLOR = "#2f8f5b";
export const MATCHING_COLOR = "#4f8fd8";
export const PENDING_COLOR = "#7a5cd8";
export const INSPECTED_CLUE_COLOR = "#d8c88a";
export const DISABLED_BOUNDARY_COLOR = "#7d7d7d";
export const BOUNDARY_HIT_COLOR = "#0b0f12";

/** Wide, nearly invisible line that catches a tap on a painted clue outline. */
export const RECORDED_CLUE_BOUNDARY_HIT_LAYER = "recorded-clue-boundary-hit";

/** Private Hider pin colours; candidate and confirmed pins stay distinguishable. */
export const HIDER_PIN_COLOR = "#f2efe4";
export const HIDER_CANDIDATE_PIN_COLOR = "#d8c88a";
