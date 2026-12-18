import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import Map, { NavigationControl } from "react-map-gl/mapbox";
import type {
    MapMouseEvent,
    MapRef,
    ViewStateChangeEvent,
} from "react-map-gl/mapbox";
import "mapbox-gl/dist/mapbox-gl.css";

import { DEFAULT_VIEW_STATE } from "../../consts/coordinates";
import { MapStatus } from "../../consts/mapLayers";
import { useMapData } from "../../hooks/useMapData";
import { useHiderLocation } from "../../hooks/useHiderLocation";
import { areaBounds, type Area, type CluePoint } from "../../utils/clues";
import {
    confirmHiderAnswer,
    createHiderAnswerState,
    hiderAnswerApproval,
    selectHiderAnswer,
} from "../../utils/hiderAnswer";
import type { QuestionAnswer } from "../../utils/questionOutcome";
import {
    hiderAssistanceFor,
    type HiderAssistance,
} from "../../utils/hiderAssistance";
import { landmarkCoordinates } from "../../utils/landmarkLayers";
import { DEFAULT_MAP_STYLE, mapStyleUrl, type MapStyleId } from "../../utils/mapStyles";
import { framingPadding, placementReticleCenter } from "../../utils/mapViewport";
import {
    readMapPoint,
    readMapCenter,
    useCrosshairPlacement,
} from "../../utils/pointPlacement";
import { describeQuestion, type QuestionLink } from "../../utils/shareLinks";
import MapCrosshair from "../MapCrosshair/MapCrosshair";
import SeekerPanel, { type PanelPlacement } from "../SeekerPanel/SeekerPanel";
import HiderMapOverlays from "./HiderMapOverlays";
import HiderQuestionPanel from "./HiderQuestionPanel";
import styles from "./Hider.module.css";

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN as string;

type Bounds = [[number, number], [number, number]];

function boundsFromPoints(points: readonly CluePoint[]): Bounds | null {
    if (points.length === 0) return null;
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    for (const point of points) {
        if (!Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) continue;
        west = Math.min(west, point.longitude);
        east = Math.max(east, point.longitude);
        south = Math.min(south, point.latitude);
        north = Math.max(north, point.latitude);
    }
    if (![west, south, east, north].every(Number.isFinite)) return null;
    if (west === east) {
        west -= 1e-5;
        east += 1e-5;
    }
    if (south === north) {
        south -= 1e-5;
        north += 1e-5;
    }
    return [[west, south], [east, north]];
}

function mergeBounds(first: Bounds | null, second: Bounds | null): Bounds | null {
    if (!first) return second;
    if (!second) return first;
    return [
        [Math.min(first[0][0], second[0][0]), Math.min(first[0][1], second[0][1])],
        [Math.max(first[1][0], second[1][0]), Math.max(first[1][1], second[1][1])],
    ];
}

function boundsOfArea(area: Area): Bounds | null {
    return areaBounds(area);
}

function questionBounds(
    finalQuestion: QuestionLink["question"],
    assistance: HiderAssistance
): Bounds | null {
    let bounds: Bounds | null = null;
    if (finalQuestion.kind === "radar") {
        if (assistance.kind === "radar" && assistance.geometry) {
            bounds = mergeBounds(bounds, boundsOfArea(assistance.geometry.circle));
        }
        bounds = mergeBounds(
            bounds,
            boundsFromPoints([finalQuestion.center])
        );
    } else if (finalQuestion.kind === "thermometer") {
        bounds = mergeBounds(
            bounds,
            boundsFromPoints([finalQuestion.start, finalQuestion.finish])
        );
    } else if (assistance.kind === "matching") {
        const points: CluePoint[] = [];
        for (const feature of assistance.assistance.features) {
            if (feature.kind === "landmark") {
                points.push(feature.point);
            } else {
                bounds = mergeBounds(bounds, boundsOfArea(feature.geometry));
            }
        }
        bounds = mergeBounds(bounds, boundsFromPoints(points));
    }
    return bounds;
}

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
    const lastFitRef = useRef({ target: "", layout: "" });
    const userMovedMap = useRef(false);
    const autoPlacementAttempted = useRef(false);

    const finalized = useMemo(
        () => ({ reference: link.reference, question: link.question }),
        [link]
    );
    const question = finalized.question;
    const description = useMemo(() => describeQuestion(question), [question]);

    const [viewState, setViewState] = useState(DEFAULT_VIEW_STATE);
    const [mapStyle, setMapStyle] = useState<MapStyleId>(DEFAULT_MAP_STYLE);
    const [mapReady, setMapReady] = useState(false);
    const [layoutVersion, setLayoutVersion] = useState(0);
    const [panelOpen, setPanelOpen] = useState(true);
    const [adjustingPin, setAdjustingPin] = useState(false);
    const [reticleCenter, setReticleCenter] = useState<{ x: number; y: number } | null>(
        null
    );
    const [answerState, setAnswerState] = useState(createHiderAnswerState);
    const [confirmedSuggestion, setConfirmedSuggestion] = useState<{
        reference: string;
        answer: QuestionAnswer;
        suggestion: QuestionAnswer | null;
    } | null>(null);

    const crosshairMode = useCrosshairPlacement();
    const { playableArea, supDistrictData } = useMapData();
    const {
        hiderLocation,
        candidate,
        candidateSource,
        isPlacing,
        locationStatus,
        startPlacement,
        placeManually,
        confirmPlacement,
        cancelPlacement,
        clearLocation,
    } = useHiderLocation();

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
        startPlacement();
    }, [hiderLocation, isPlacing, startPlacement]);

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
        const base = questionBounds(question, assistance);
        const fitPin = isPlacing
            ? candidateSource === "device" ? candidate : hiderLocation
            : hiderLocation;
        return mergeBounds(base, boundsFromPoints(fitPin ? [fitPin] : []));
    }, [question, assistance, isPlacing, candidateSource, candidate, hiderLocation]);

    const fitKey = fitBounds
        ? fitBounds.flat().map((value) => value.toFixed(6)).join(",")
        : "";

    useEffect(() => {
        const bumpLayout = () => setLayoutVersion((version) => version + 1);
        window.addEventListener("resize", bumpLayout);
        const panel = panelRef.current;
        const observer = panel ? new ResizeObserver(bumpLayout) : null;
        if (panel && observer) observer.observe(panel);
        return () => {
            window.removeEventListener("resize", bumpLayout);
            observer?.disconnect();
        };
    }, [panelOpen]);

    useEffect(() => {
        if (!mapReady || !fitBounds || fitKey === "" || !mapRef.current) return;
        const targetChanged = fitKey !== lastFitRef.current.target;
        if (targetChanged) userMovedMap.current = false;
        if (userMovedMap.current) return;
        const layout = `${panelOpen}:${layoutVersion}:${window.innerWidth}x${window.innerHeight}`;
        if (!targetChanged && layout === lastFitRef.current.layout) return;
        const frame = requestAnimationFrame(() => {
            const map = mapRef.current;
            if (!map) return;
            const rect = panelOpen ? panelRef.current?.getBoundingClientRect() : null;
            const padding = framingPadding({
                viewport: { width: window.innerWidth, height: window.innerHeight },
                panel: rect && rect.width > 0 && rect.height > 0
                    ? {
                          left: rect.left,
                          top: rect.top,
                          right: rect.right,
                          bottom: rect.bottom,
                      }
                    : null,
            });
            map.fitBounds(fitBounds, {
                padding,
                maxZoom: 15,
                duration: 0,
                // Instant framing has no motion; essential keeps Mapbox's
                // reduced-motion jumpTo path from dropping the fitted camera.
                essential: true,
            });
            lastFitRef.current = { target: fitKey, layout };
        });
        return () => cancelAnimationFrame(frame);
    }, [mapReady, fitBounds, fitKey, panelOpen, layoutVersion]);

    const markUserMapInteraction = useCallback(() => {
        userMovedMap.current = true;
    }, []);

    const showCrosshair = panelOpen && isPlacing && crosshairMode &&
        (candidate === null || adjustingPin);

    useLayoutEffect(() => {
        if (!showCrosshair) {
            setReticleCenter(null);
            return;
        }
        const update = () => {
            const sheet = panelRef.current?.getBoundingClientRect();
            const next = placementReticleCenter({
                viewport: {
                    left: 0,
                    top: 0,
                    right: window.innerWidth,
                    bottom: window.innerHeight,
                },
                panel: sheet
                    ? {
                          left: sheet.left,
                          top: sheet.top,
                          right: sheet.right,
                          bottom: sheet.bottom,
                      }
                    : null,
            });
            setReticleCenter((current) =>
                current && current.x === next.x && current.y === next.y
                    ? current
                    : next
            );
        };
        update();
        const observer = new ResizeObserver(update);
        if (panelRef.current) observer.observe(panelRef.current);
        window.addEventListener("resize", update);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", update);
        };
    }, [showCrosshair, panelOpen]);

    const selectAnswer = useCallback((answer: "keep" | "exclude") => {
        setAnswerState((current) => selectHiderAnswer(current, answer));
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
    }, [answerState.selected, assistance.suggestion, finalized.reference]);

    const approval = hiderAnswerApproval(answerState, finalized.reference);
    const suggestionChanged = approval !== null &&
        confirmedSuggestion !== null &&
        confirmedSuggestion.reference === finalized.reference &&
        confirmedSuggestion.answer === approval.answer &&
        assistance.suggestion !== null &&
        assistance.suggestion !== approval.answer &&
        assistance.suggestion !== confirmedSuggestion.suggestion;

    const startPlacementFresh = useCallback(() => {
        setAdjustingPin(false);
        startPlacement();
    }, [startPlacement]);

    const confirmPlacementFromPanel = useCallback(() => {
        confirmPlacement();
        setAdjustingPin(false);
    }, [confirmPlacement]);

    const cancelPlacementFromPanel = useCallback(() => {
        setAdjustingPin(false);
        cancelPlacement();
    }, [cancelPlacement]);

    const clearPin = useCallback(() => {
        setAdjustingPin(false);
        clearLocation();
    }, [clearLocation]);

    const crosshairPoint = useCallback(() => {
        mapRef.current?.stop();
        return reticleCenter
            ? readMapPoint(mapRef.current, reticleCenter)
            : readMapCenter(mapRef.current);
    }, [reticleCenter]);

    const confirmCrosshair = useCallback(() => {
        const point = crosshairPoint();
        if (!point) return;
        // The phone crosshair confirm is the explicit pin confirmation.
        placeManually(point);
        confirmPlacement();
        setAdjustingPin(false);
    }, [crosshairPoint, placeManually, confirmPlacement]);

    const cancelCrosshair = useCallback(() => {
        if (adjustingPin) {
            setAdjustingPin(false);
            return;
        }
        cancelPlacement();
    }, [adjustingPin, cancelPlacement]);

    const handleMapClick = useCallback((event: MapMouseEvent) => {
        if (showCrosshair) return;
        if (isPlacing && !crosshairMode) {
            placeManually({
                longitude: event.lngLat.lng,
                latitude: event.lngLat.lat,
            });
        }
    }, [showCrosshair, isPlacing, crosshairMode, placeManually]);

    const toggleMapStyle = useCallback(() => {
        setMapStyle((current) => current === "dark" ? "light" : "dark");
    }, []);

    const placement: PanelPlacement | null = showCrosshair
        ? {
              direction: adjustingPin
                  ? "Move the map under the crosshair to adjust your pin, then confirm."
                  : "Move the map under the crosshair, then confirm your pin.",
              confirmLabel: "Confirm pin",
              confirmTestId: "hider-confirm-pin",
              cancelTestId: "hider-cancel-pin",
              onConfirm: confirmCrosshair,
              onCancel: cancelCrosshair,
          }
        : null;

    const pinState = isPlacing
        ? candidate ? "candidate" : locationStatus
        : hiderLocation ? "confirmed" : "none";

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
                    onLoad={() => setMapReady(true)}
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
                        title={description.title}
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
                            onStartPlacement={startPlacementFresh}
                            onConfirmPlacement={confirmPlacementFromPanel}
                            onCancelPlacement={cancelPlacementFromPanel}
                            onAdjustPlacement={() => setAdjustingPin(true)}
                            onClearLocation={clearPin}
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
