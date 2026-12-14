/**
 * Spherical Mercator helpers used by both the Voronoi clue boundaries and the
 * Thermometer divider. Keeping one implementation means the two map layers
 * cannot disagree about where a latitude lands.
 */

const RADIANS_PER_DEGREE = Math.PI / 180;

/** Project a latitude to the unitless Mercator y used by map layers. */
export function mercatorY(latitude: number): number {
    return -Math.log(
        Math.tan(Math.PI / 4 + latitude * RADIANS_PER_DEGREE / 2)
    ) / RADIANS_PER_DEGREE;
}

export function inverseMercatorY(y: number): number {
    return (2 * Math.atan(Math.exp(-y * RADIANS_PER_DEGREE)) - Math.PI / 2) /
        RADIANS_PER_DEGREE;
}
