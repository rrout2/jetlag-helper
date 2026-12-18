import { radarArea, type Area, type CluePoint } from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";
import type { QuestionAnswer } from "./questionOutcome.ts";
import { thermometerDistanceMiles } from "./thermometerQuestion.ts";

/**
 * Radar geometry and Hider suggestion.
 *
 * Comparison uses the same unrounded geographic distance rule as Thermometer,
 * with no uncertainty buffer. The asked radius is stored in miles and the
 * exact boundary belongs to Inside, so map rendering never decides an answer.
 */

export type RadarQuestion = {
    kind: "radar";
    center: CluePoint;
    radiusMiles: number;
    label?: string;
};

export type RadarVerdict = "inside" | "outside";

export type RadarSuggestion =
    | {
          status: "suggested";
          /** The legal answer for this verdict: keep = Inside, exclude = Outside. */
          answer: QuestionAnswer;
          verdict: RadarVerdict;
      }
    | {
          status: "unavailable";
          reason: "no-pin" | "invalid-question";
      };

export type RadarMapGeometry = {
    center: CluePoint;
    radiusMiles: number;
    radiusLabel: string;
    circle: Area;
};

const RADIUS_UNIT = "miles";

function isPositiveFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validate the finalized Radar inputs and clone them for isolated use. */
export function parseRadarQuestion(value: unknown): RadarQuestion | null {
    if (!isRecord(value)) return null;
    if (value.kind !== "radar") return null;
    if (!isGeoPoint(value.center)) return null;
    if (!isPositiveFiniteNumber(value.radiusMiles)) return null;
    if (value.label !== undefined && typeof value.label !== "string") return null;
    // radiusMiles is already unambiguous; reject an explicit conflicting unit.
    if (value.units !== undefined && value.units !== RADIUS_UNIT) return null;

    return {
        kind: "radar",
        center: {
            longitude: value.center.longitude,
            latitude: value.center.latitude,
        },
        radiusMiles: value.radiusMiles,
        ...(value.label === undefined ? {} : { label: value.label }),
    };
}

export function radarRadiusLabel(radiusMiles: number): string {
    return `${radiusMiles} mi`;
}

/**
 * Suggest Inside/Outside from a confirmed Hider pin. The result never carries
 * the pin or intermediate distance, so it is safe to hand to display code.
 */
export function suggestRadarAnswer(
    questionInput: unknown,
    hiderPin: CluePoint | null | undefined
): RadarSuggestion {
    const question = parseRadarQuestion(questionInput);
    if (!question) {
        return { status: "unavailable", reason: "invalid-question" };
    }
    // An unusable pin counts as no confirmed pin; assistance stays advisory.
    if (hiderPin === null || hiderPin === undefined || !isGeoPoint(hiderPin)) {
        return { status: "unavailable", reason: "no-pin" };
    }

    const distanceMiles = thermometerDistanceMiles(question.center, hiderPin);
    const inside = distanceMiles <= question.radiusMiles;
    return {
        status: "suggested",
        answer: inside ? "keep" : "exclude",
        verdict: inside ? "inside" : "outside",
    };
}

/**
 * Render inputs for the finalized circle, center and asked radius. There is
 * deliberately no measuring line or Hider pin property.
 */
export function radarMapGeometry(
    questionInput: unknown,
    playableArea: Area
): RadarMapGeometry | null {
    const question = parseRadarQuestion(questionInput);
    if (!question) return null;

    return {
        center: { ...question.center },
        radiusMiles: question.radiusMiles,
        radiusLabel: radarRadiusLabel(question.radiusMiles),
        circle: radarArea(
            question.center,
            question.radiusMiles,
            playableArea
        ),
    };
}
