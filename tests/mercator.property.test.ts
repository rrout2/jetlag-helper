import assert from "node:assert/strict";
import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/node";
import { inverseMercatorY, mercatorY } from "../src/utils/mercator.ts";

const ROUND_TRIP_TOLERANCE = 1e-6;

propTest(
    "mercator projection round-trips wide, polar, and San Francisco latitudes",
    property(
        gen.oneOf(
            gen.float64({ min: -85, max: 85 }),
            gen.float64({ min: -89.99, max: -80 }),
            gen.float64({ min: 80, max: 89.99 }),
            gen.float64({ min: 37.6, max: 37.8 }),
        ),
        (latitude) => {
            const projected = mercatorY(latitude);
            assert.ok(
                Number.isFinite(projected),
                `mercatorY(${latitude}) must be finite, got ${projected}`,
            );
            const recovered = inverseMercatorY(projected);
            const drift = Math.abs(recovered - latitude);
            assert.ok(
                drift <= ROUND_TRIP_TOLERANCE,
                `round-trip drift for ${latitude}: got ${recovered} (drift ${drift})`,
            );
        },
    ),
);

propTest(
    "mercatorY is strictly decreasing over ordered finite latitudes",
    property(
        gen.float64({ min: -89.98, max: 89.98 }),
        gen.float64({ min: 1e-6, max: 0.01 }),
        (center, gap) => {
            const south = center - gap / 2;
            const north = center + gap / 2;
            const southY = mercatorY(south);
            const northY = mercatorY(north);
            assert.ok(
                Number.isFinite(southY) && Number.isFinite(northY),
                `expected finite y for [${south}, ${north}], got [${southY}, ${northY}]`,
            );
            assert.ok(
                southY > northY,
                `expected mercatorY(${south}) > mercatorY(${north}), got ${southY} <= ${northY}`,
            );
        },
    ),
);

propTest(
    "inverseMercatorY maps every finite y into a finite latitude in [-90, 90]",
    property(gen.float64({ allowNan: false, allowInfinity: false }), (y) => {
        const latitude = inverseMercatorY(y);
        assert.ok(
            Number.isFinite(latitude),
            `inverseMercatorY(${y}) must be finite, got ${latitude}`,
        );
        assert.ok(
            latitude >= -90 && latitude <= 90,
            `inverseMercatorY(${y}) must stay within [-90, 90], got ${latitude}`,
        );
    }),
);

propTest(
    "mercatorY projects the equator to zero and hemispheres to opposite signs",
    property(
        gen.float64({ min: 1e-6, max: 89 }),
        gen.float64({ min: 1e-6, max: 89 }),
        (north, southMagnitude) => {
            assert.ok(
                Math.abs(mercatorY(0)) <= 1e-12,
                `mercatorY(0) must be ~0, got ${mercatorY(0)}`,
            );
            assert.ok(
                mercatorY(north) < 0,
                `north latitude ${north} must project negative, got ${mercatorY(north)}`,
            );
            assert.ok(
                mercatorY(-southMagnitude) > 0,
                `south latitude ${-southMagnitude} must project positive, got ${mercatorY(-southMagnitude)}`,
            );
        },
    ),
);
