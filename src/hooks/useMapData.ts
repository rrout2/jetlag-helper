import { useEffect, useState } from "react";
import type { FeatureCollection } from "geojson";
import type { Area } from "../utils/clues.ts";
import { loadPlayableArea, playableAreaUrl } from "../utils/playableArea.ts";
import {
    loadSupervisorDistricts,
    supervisorDistrictsUrl,
} from "../utils/supervisorDistricts.ts";

/**
 * The two city datasets the map needs: the playable polygon that every
 * percentage, mask and deduction uses, and the supervisor districts that
 * Matching can select by containment.
 */
export function useMapData(): {
    playableArea: Area | null;
    supDistrictData: FeatureCollection | null;
} {
    const [playableArea, setPlayableArea] = useState<Area | null>(null);
    const [supDistrictData, setSupDistrictData] =
        useState<FeatureCollection | null>(null);

    useEffect(() => {
        let cancelled = false;
        loadPlayableArea(playableAreaUrl(import.meta.env.BASE_URL))
            .then((area) => {
                if (!cancelled) setPlayableArea(area);
            })
            .catch((error) => console.error("Error loading the playable area:", error));
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        loadSupervisorDistricts(supervisorDistrictsUrl(import.meta.env.BASE_URL))
            .then((data) => {
                if (!cancelled) setSupDistrictData(data);
            })
            .catch((error) => console.error("Error loading supervisor districts:", error));
        return () => {
            cancelled = true;
        };
    }, []);

    return { playableArea, supDistrictData };
}
