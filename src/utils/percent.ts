/**
 * One percentage format for the badge, answer summaries, previews and archived
 * games. The thresholds are named because each one is a deliberate wording
 * choice, not a rounding accident.
 */

const FULL_PERCENT = 100;
const NEARLY_FULL_PERCENT = 99.95;
const WHOLE_PERCENT_MIN = 10;
const NEGLIGIBLE_PERCENT = 0.1;

export function formatPercent(fraction: number): string {
    const percent = fraction * 100;
    if (percent === FULL_PERCENT) return "100%";
    if (percent > NEARLY_FULL_PERCENT) return ">99%";
    // Rounding a value just below full must not borrow the reserved 100%
    // wording; cap the whole-percent wording at 99% until ">99%" takes over.
    if (percent >= WHOLE_PERCENT_MIN) return `${Math.min(99, Math.round(percent))}%`;
    if (percent > 0 && percent < NEGLIGIBLE_PERCENT) return "<0.1%";
    return `${percent.toFixed(1)}%`;
}
