import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import Map, { NavigationControl } from "react-map-gl/mapbox";
import type {
    MapRef,
    ViewStateChangeEvent,
} from "react-map-gl/mapbox";
import "mapbox-gl/dist/mapbox-gl.css";

import { DEFAULT_VIEW_STATE } from "../../consts/coordinates";
import { MapStatus } from "../../consts/mapLayers";
import { useMapData } from "../../hooks/useMapData";
import { useHiderLocation } from "../../hooks/useHiderLocation";
import { useHiderCrosshair } from "../../hooks/useHiderCrosshair";
import { useHiderMapFraming } from "../../hooks/useHiderMapFraming";
import {
    confirmHiderAnswer,
    createHiderAnswerState,
    hiderAnswerApproval,
    selectHiderAnswer,
} from "../../utils/hiderAnswer";
import type { QuestionAnswer } from "../../utils/questionOutcome";
import { hiderAssistanceFor } from "../../utils/hiderAssistance";
import { hiderMapBounds } from "../../utils/hiderMapBounds";
import { landmarkCoordinates } from "../../utils/landmarkLayers";
import { DEFAULT_MAP_STYLE, mapStyleUrl, type MapStyleId } from "../../utils/mapStyles";
import { useCrosshairPlacement } from "../../utils/pointPlacement";
import type { QuestionLink } from "../../utils/shareLinks";
import MapCrosshair from "../MapCrosshair/MapCrosshair";
import SeekerPanel, { type PanelPlacement } from "../SeekerPanel/SeekerPanel";
import HiderMapOverlays from "./HiderMapOverlays";
import HiderQuestionPanel from "./HiderQuestionPanel";
import {
    crosshairPlacementCopy,
    hiderQuestionPinState,
    type HiderStep,
} from "./hiderQuestionUi";
import { hiderShortQuestion } from "./hiderQuestionText";
import styles from "./Hider.module.css";

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN as string;

export type HiderQuestionPageProps = {
    link: QuestionLink;
};

/**
 * Hider-facing question and answer screen opened directly from a question
 * link. The confirmed private pin comes from its own local store; answer
 * approval is scoped to this mounted route and never written to Seeker data.
 */
export default function HiderQuestionPage({ link }: HiderQuestionPageProps) {
    const mapRef = useRef<MapRef>(null);
    const panelRef = useRef<HTMLElement>(null);
    const autoPlacementAttempted = useRef(false);

    const finalized = useMemo(
        () => ({ reference: link.reference, question: link.question }),
        [link]
    );
    const question = finalized.question;
    const questionTitle = useMemo(() => hiderShortQuestion(question), [question]);

    const [viewState, setViewState] = useState(DEFAULT_VIEW_STATE);
    const [mapStyle, setMapStyle] = useState<MapStyleId>(DEFAULT_MAP_STYLE);
    const [panelOpen, setPanelOpen] = useState(true);
    const [answerState, setAnswerState] = useState(createHiderAnswerState);
    const [confirmedSuggestion, setConfirmedSuggestion] = useState<{
        reference: string;
        answer: QuestionAnswer;
        suggestion: QuestionAnswer | null;
    } | null>(null);

    const crosshairMode = useCrosshairPlacement();
    const { playableArea, supDistrictData } = useMapData();
    const location = useHiderLocation();
    const {
        hiderLocation,
        candidate,
        candidateSource,
        isPlacing,
        locationStatus,
        startPlacement: startLocationPlacement,
    } = location;
    const [screen, setScreen] = useState<HiderStep>(() =>
        hiderLocation !== null ? "answer" : "location"
    );
    const returnScreenRef = useRef<HiderStep | null>(null);

    // With no saved point, offer a fresh device location once per question
    // link. Manual placement is available immediately while it is pending.
    useEffect(() => {
        if (autoPlacementAttempted.current) return;
        if (hiderLocation !== null) {
            autoPlacementAttempted.current = true;
            return;
        }
        if (isPlacing) return;
        autoPlacementAttempted.current = true;
        startLocationPlacement();
    }, [hiderLocation, isPlacing, startLocationPlacement]);

    const matchingMapData = useMemo(() => {
        if (question.kind !== "matching") return null;
        if (question.category === MapStatus.SUPERVISOR_DISTRICTS) {
            return {
                landmarks: null,
                districts: supDistrictData?.features ?? null,
            };
        }
        return {
            landmarks: landmarkCoordinates(question.category),
            districts: null,
        };
    }, [question, supDistrictData]);

    const assistance = useMemo(
        () => hiderAssistanceFor(question, hiderLocation, matchingMapData, playableArea),
        [question, hiderLocation, matchingMapData, playableArea]
    );

    const fitBounds = useMemo(() => {
        // While placing, only a device-prefilled candidate frames the map;
        // manual tentative pins are framed after explicit confirmation.
        const fitPin = isPlacing
            ? candidateSource === "device" ? candidate : hiderLocation
            : hiderLocation;
        return hiderMapBounds(question, assistance, fitPin);
    }, [question, assistance, isPlacing, candidateSource, candidate, hiderLocation]);

    const { onLoad: handleMapLoad, onUserInteraction: markUserMapInteraction } =
        useHiderMapFraming({
            mapRef,
            panelRef,
            panelOpen,
            bounds: fitBounds,
        });

    const {
        adjustingPin,
        showCrosshair,
        reticleCenter,
        adjustPlacement,
        startPlacement,
        confirmPlacement,
        cancelPlacement,
        clearLocation,
        confirmCrosshair,
        cancelCrosshair,
        handleMapClick,
    } = useHiderCrosshair({
        mapRef,
        panelRef,
        panelOpen,
        crosshairMode,
        location,
    });

    const startLocationChange = useCallback(() => {
        if (screen !== "location") {
            returnScreenRef.current = screen;
            setScreen("location");
        }
        startPlacement();
    }, [screen, startPlacement]);

    const confirmLocation = useCallback(() => {
        if (candidate === null) return;
        const destination = returnScreenRef.current ?? "answer";
        returnScreenRef.current = null;
        confirmPlacement();
        setScreen(destination);
    }, [candidate, confirmPlacement]);

    const cancelLocation = useCallback(() => {
        const destination = returnScreenRef.current ?? "answer";
        returnScreenRef.current = null;
        cancelPlacement();
        setScreen(destination);
    }, [cancelPlacement]);

    const confirmCrosshairLocation = useCallback(() => {
        const destination = returnScreenRef.current ?? "answer";
        returnScreenRef.current = null;
        confirmCrosshair();
        setScreen(destination);
    }, [confirmCrosshair]);

    const cancelCrosshairLocation = useCallback(() => {
        if (adjustingPin) {
            cancelCrosshair();
            return;
        }
        const destination = returnScreenRef.current ?? "answer";
        returnScreenRef.current = null;
        cancelCrosshair();
        setScreen(destination);
    }, [adjustingPin, cancelCrosshair]);

    const answerManually = useCallback(() => {
        returnScreenRef.current = null;
        cancelPlacement();
        setScreen("answer");
    }, [cancelPlacement]);

    const changeAnswer = useCallback(() => {
        setScreen("answer");
    }, []);

    const selectAnswer = useCallback((answer: "keep" | "exclude") => {
        setAnswerState((current) => selectHiderAnswer(current, answer));
        setScreen("confirm");
    }, []);

    const confirmAnswer = useCallback(() => {
        const selected = answerState.selected;
        if (selected === null) return;
        setAnswerState((current) =>
            confirmHiderAnswer(current, finalized.reference)
        );
        setConfirmedSuggestion({
            reference: finalized.reference,
            answer: selected,
            suggestion: assistance.suggestion,
        });
        setScreen("share");
    }, [answerState.selected, assistance.suggestion, finalized.reference]);

    const approval = hiderAnswerApproval(answerState, finalized.reference);
    const suggestionChanged = approval !== null &&
        confirmedSuggestion !== null &&
        confirmedSuggestion.reference === finalized.reference &&
        confirmedSuggestion.answer === approval.answer &&
        assistance.suggestion !== null &&
        assistance.suggestion !== approval.answer &&
        assistance.suggestion !== confirmedSuggestion.suggestion;

    const toggleMapStyle = useCallback(() => {
        setMapStyle((current) => current === "dark" ? "light" : "dark");
    }, []);

    const placement: PanelPlacement | null = showCrosshair
        ? {
              ...crosshairPlacementCopy(adjustingPin),
              onConfirm: confirmCrosshairLocation,
              onCancel: cancelCrosshairLocation,
          }
        : null;

    const pinState = hiderQuestionPinState(
        isPlacing,
        candidate,
        hiderLocation,
        locationStatus
    );
    const activeScreen: HiderStep =
        screen === "share" && approval === null
            ? "answer"
            : screen === "confirm" && answerState.selected === null
              ? "answer"
              : screen;

    return (
        <div
            className={styles.app}
            data-testid="hider-question-view"
            data-question-kind={question.kind}
            data-reference={finalized.reference}
            data-map-style={mapStyle}
            data-pin-state={pinState}
            data-suggested-answer={assistance.suggestion ?? "none"}
            data-confirmed-answer={approval ? approval.answer : "none"}
        >
            <div className={styles.mapWrapper}>
                <Map
                    {...viewState}
                    ref={mapRef}
                    onMove={(event: ViewStateChangeEvent) =>
                        setViewState(event.viewState)
                    }
                    onMouseDown={markUserMapInteraction}
                    onTouchStart={markUserMapInteraction}
                    onWheel={markUserMapInteraction}
                    onLoad={handleMapLoad}
                    mapboxAccessToken={MAPBOX_TOKEN}
                    style={{ width: "100%", height: "100%" }}
                    mapStyle={mapStyleUrl(mapStyle)}
                    onClick={handleMapClick}
                    maxPitch={0}
                >
                    <HiderMapOverlays
                        question={question}
                        assistance={assistance}
                        confirmedPin={hiderLocation}
                        candidatePin={isPlacing ? candidate : null}
                    />
                    <NavigationControl position="top-right" />
                </Map>
                {showCrosshair && (
                    <MapCrosshair testId="hider-crosshair" center={reticleCenter} />
                )}
                {!panelOpen && (
                    <button
                        type="button"
                        className={styles.reopenPanel}
                        onClick={() => setPanelOpen(true)}
                        data-testid="hider-open-panel"
                    >
                        Show question
                    </button>
                )}
                {panelOpen && (
                    <SeekerPanel
                        panelRef={panelRef}
                        view="hider"
                        variant="hider"
                        kicker="Hider question"
                        title={questionTitle}
                        closeLabel="Close question panel"
                        onClose={() => setPanelOpen(false)}
                        placement={placement}
                    >
                        <HiderQuestionPanel
                            finalized={finalized}
                            assistance={assistance}
                            answerState={answerState}
                            approval={approval}
                            suggestionChanged={suggestionChanged}
                            hiderLocation={hiderLocation}
                            candidate={candidate}
                            candidateSource={candidateSource}
                            isPlacing={isPlacing}
                            locationStatus={locationStatus}
                            crosshairMode={crosshairMode}
                            placementActive={showCrosshair}
                            screen={activeScreen}
                            onStartPlacement={startLocationChange}
                            onConfirmPlacement={confirmLocation}
                            onCancelPlacement={cancelLocation}
                            onAdjustPlacement={adjustPlacement}
                            onClearLocation={clearLocation}
                            onAnswerManually={answerManually}
                            onChangeAnswer={changeAnswer}
                            onSelectAnswer={selectAnswer}
                            onConfirmAnswer={confirmAnswer}
                            mapStyle={mapStyle}
                            onToggleMapStyle={toggleMapStyle}
                        />
                    </SeekerPanel>
                )}
            </div>
        </div>
    );
}
