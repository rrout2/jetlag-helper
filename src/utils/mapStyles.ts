/**
 * Basemap choices for Settings → Appearance. The style is a display preference
 * of its own: picking the dark basemap or the satellite view must not turn the
 * app's dark mode on, and dark mode must not override the chosen map.
 */

export const MAP_STYLE_OPTIONS = [
    { id: "streets", label: "Streets", url: "mapbox://styles/mapbox/streets-v12" },
    { id: "light", label: "Light", url: "mapbox://styles/mapbox/light-v11" },
    { id: "dark", label: "Dark", url: "mapbox://styles/mapbox/dark-v10" },
    { id: "outdoors", label: "Outdoors", url: "mapbox://styles/mapbox/outdoors-v12" },
    { id: "satellite", label: "Satellite", url: "mapbox://styles/mapbox/satellite-streets-v12" },
] as const;

export type MapStyleId = (typeof MAP_STYLE_OPTIONS)[number]["id"];

export const DEFAULT_MAP_STYLE: MapStyleId = "streets";

function findStyle(id: MapStyleId) {
    return MAP_STYLE_OPTIONS.find((style) => style.id === id) ?? MAP_STYLE_OPTIONS[0];
}

export function isMapStyleId(value: unknown): value is MapStyleId {
    return MAP_STYLE_OPTIONS.some((style) => style.id === value);
}

export function mapStyleUrl(id: MapStyleId): string {
    return findStyle(id).url;
}

export function mapStyleLabel(id: MapStyleId): string {
    return findStyle(id).label;
}
