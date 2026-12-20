import { choice, expect, test } from "@anomaly/tear/mbt";

import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    // A captured location makes the question previewable without another tap.
    { op: "mockLocation", mode: "fixed" },
    { op: "openRadarPrompt" },
    { op: "setRadarRadius", preset: 0.5 },
    // Invalid radii never offer a submission.
    { op: "setRadarRadius", custom: "0" },
    { op: "setRadarRadius", custom: "1" },
    // Browsing both outcomes is reversible and records nothing.
    { op: "selectRadarPreview", answer: "keep" },
    { op: "selectRadarPreview", answer: "exclude" },
    // Record No, outside immediately; the panel closes to the map.
    { op: "answerRadar", answer: "exclude" },
    { op: "undoAnswer" },
    // Record Yes, inside after the undo.
    { op: "answerRadar", answer: "keep" },
    { op: "openClues" },
];

type PreviewBeforeAnswer = {
    keep: number | null;
    exclude: number | null;
};

function roughly(a: number | null, b: number | null, tolerance = 1.1): boolean {
    return a !== null && b !== null && Math.abs(a - b) <= tolerance;
}

function percent(text: string | null): number | null {
    const match = /([\d.]+)%/.exec(text ?? "");
    return match ? Number(match[1]) : null;
}

export default test<
    SeekerAction,
    PreviewBeforeAnswer,
    { seeker: typeof seeker }
>({
    id: "seeker-radar-outcomes",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ keep: null, exclude: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "answerRadar") {
            // The snapshot predates this action. Keep the last visible preview
            // when answering, because the answer itself closes the panel.
            const preview = world.snapshots.seeker.preview;
            if (preview) {
                world.state.keep = preview.keep;
                world.state.exclude = preview.exclude;
            }
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: PreviewBeforeAnswer;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 2) {
            expect(snapshot.panel, "radar-open").toEqual("radar");
            expect(snapshot.locationStatus, "captured-location-pins-origin").toEqual("available");
            expect(snapshot.draft?.kind === "radar" && snapshot.draft.radius, "default-radius-saved")
                .toEqual("1");
            expect(snapshot.radarSaveDisabled, "valid-default-can-be-answered").toEqual(false);
        }
        if (step === 3) {
            expect(snapshot.preview !== null, "both-outcomes-previewable").toEqual(true);
            expect(snapshot.preview?.keep !== null, "inside-share-visible").toEqual(true);
            expect(snapshot.preview?.exclude !== null, "outside-share-visible").toEqual(true);
            expect(
                roughly(
                    (snapshot.preview?.keep ?? 0) + (snapshot.preview?.exclude ?? 0),
                    100
                ),
                "outcome-shares-cover-the-current-area"
            ).toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.radarRadiusError, "zero-radius-is-invalid").toEqual(
                "Enter a positive distance."
            );
            expect(snapshot.radarSaveDisabled, "invalid-radii-cannot-submit").toEqual(true);
            expect(snapshot.clues, "invalid-radius-records-nothing").toEqual(0);
        }
        if (step === 5) {
            expect(snapshot.radarRadiusError, "valid-radius-clears-error").toEqual(null);
            expect(snapshot.radarSaveDisabled, "valid-radius-can-submit").toEqual(false);
        }
        if (step === 6 || step === 7) {
            const answer = step === 6 ? "keep" : "exclude";
            expect(snapshot.preview?.selected, "preview-selection-is-reversible")
                .toEqual(answer);
            expect(snapshot.clues, "preview-records-no-clue").toEqual(0);
            expect(snapshot.activeClues, "preview-does-not-constrain").toEqual(0);
            expect(snapshot.remainingText?.startsWith("100%"), "preview-keeps-the-area")
                .toEqual(true);
            expect(snapshot.summary, "preview-shows-no-result").toEqual(null);
        }
        if (step === 8) {
            expect(snapshot.panel, "answered-question-closes-to-map").toEqual(null);
            expect(snapshot.draft, "completed-draft-cleared").toEqual(null);
            expect(snapshot.clues, "outside-answer-recorded-once").toEqual(1);
            expect(snapshot.answers, "outside-is-an-exclusion").toEqual(["exclude"]);
            expect(snapshot.summary?.answer, "summary-names-the-answer").toEqual("exclude");
            expect(snapshot.summary?.conflict, "outside-answer-has-area").toEqual(false);
            expect(
                roughly(snapshot.summary?.impactPercent ?? null, 100 - (state.exclude ?? 0)),
                "result-eliminates-the-previewed-outside-share"
            ).toEqual(true);
            expect(
                roughly(
                    snapshot.summary?.impactPercent ?? null,
                    snapshot.summary?.remainingPercent === null
                        ? null
                        : 100 - snapshot.summary.remainingPercent
                ),
                "eliminated-and-remaining-are-complementary"
            ).toEqual(true);
            expect(
                snapshot.summary?.remainingPercent ?? null,
                "result-matches-the-map-percentage"
            ).toEqual(percent(snapshot.remainingText));
            expect(snapshot.remainingFitEnabled, "result-can-be-fitted").toEqual(true);
        }
        if (step === 9) {
            expect(snapshot.clues, "undo-removes-the-answer").toEqual(0);
            expect(snapshot.activeClues, "undo-restores-no-constraints").toEqual(0);
            expect(snapshot.summary, "undo-clears-the-result").toEqual(null);
            expect(snapshot.remainingText?.startsWith("100%"), "undo-restores-the-area")
                .toEqual(true);
        }
        if (step === 10) {
            expect(snapshot.panel, "inside-answer-returns-to-map").toEqual(null);
            expect(snapshot.answers, "inside-is-a-keep").toEqual(["keep"]);
            expect(
                roughly(snapshot.summary?.remainingPercent ?? null, state.keep),
                "fresh-preview-kept-the-shares-before-answering"
            ).toEqual(true);
            expect(snapshot.summary?.answer, "summary-names-inside").toEqual("keep");
            expect(
                roughly(snapshot.summary?.remainingPercent ?? null, state.keep),
                "inside-result-is-the-previewed-keep-share"
            ).toEqual(true);
            expect(
                roughly(snapshot.summary?.impactPercent ?? null, 100 - (state.keep ?? 0)),
                "inside-eliminates-the-previewed-outside-share"
            ).toEqual(true);
            expect(
                snapshot.summary?.remainingPercent ?? null,
                "inside-result-matches-the-map"
            ).toEqual(percent(snapshot.remainingText));
        }
        if (step === 11) {
            expect(snapshot.panel, "clue-log-still-has-the-answer").toEqual("clues");
            expect(snapshot.rows.map(({ answer }) => answer), "answer-appears-in-log")
                .toEqual(["Inside"]);
        }
    },
});
