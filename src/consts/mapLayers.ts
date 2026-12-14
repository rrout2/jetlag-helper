export const MapStatus = {
    NONE: 0,
    AQUARIUM: 1,
    THEATERS: 2,
    MOUNTAINS: 3,
    GOLF_COURSES: 4,
    SUPERVISOR_DISTRICTS: 5,
    HOSPITALS: 6,
    DOG_PARKS: 7,
    LIBRARIES: 8,
    FARMERS_MARKETS: 9,
    FOREIGN_CONSULATES: 10,
} as const;
export type MapStatusType = (typeof MapStatus)[keyof typeof MapStatus];

/** Landmark layers shared by Matching, Layers and the map settings picker. */
export const LANDMARK_LAYERS: ReadonlyArray<{ value: MapStatusType; label: string }> = [
    { value: MapStatus.AQUARIUM, label: "Aquariums" },
    { value: MapStatus.THEATERS, label: "Theaters" },
    { value: MapStatus.MOUNTAINS, label: "Mountains" },
    { value: MapStatus.GOLF_COURSES, label: "Golf" },
    { value: MapStatus.SUPERVISOR_DISTRICTS, label: "Districts" },
    { value: MapStatus.HOSPITALS, label: "Hospitals" },
    { value: MapStatus.DOG_PARKS, label: "Dog Parks" },
    { value: MapStatus.LIBRARIES, label: "Libraries" },
    { value: MapStatus.FARMERS_MARKETS, label: "Farmers Markets" },
    { value: MapStatus.FOREIGN_CONSULATES, label: "Consulates" },
];
