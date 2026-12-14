import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./App.module.css";

import Map, {
    GeolocateControl,
    Layer,
    Marker,
    NavigationControl,
    Popup,
    Source,
} from "react-map-gl/mapbox";
import type {
    MapMouseEvent,
    MapRef,
    ViewStateChangeEvent,
} from "react-map-gl/mapbox";
// @ts-expect-error No type declaration
import * as d3 from "d3";
import * as turf from "@turf/turf";
import {
    Button,
    useTheme,
    IconButton,
    Popover,
    FormControl,
    InputLabel,
    Select,
    MenuItem,
    FormControlLabel,
    Switch,
    Tooltip,
    Chip,
    Divider,
    Dialog,
    DialogTitle,
    DialogContent,
    DialogContentText,
    DialogActions,
} from "@mui/material";
import { Settings, Delete } from "@mui/icons-material";
import "mapbox-gl/dist/mapbox-gl.css";
import {
    DEFAULT_VIEW_STATE,
    type MapCoordinates,
    TOP_LEFT,
    BOTTOM_RIGHT,
} from "./consts/coordinates";
import { MapStatus, type MapStatusType, LANDMARK_LAYERS } from "./consts/mapLayers";
import {
    CLUE_BOUNDARY_COLOR,
    isLandmarkLayer,
    landmarkCoordinates,
    landmarkMarkerStyle,
    normalizeLandmarkLayers,
    toggleLandmarkLayer,
    withTemporaryLayer,
    type LandmarkLayer,
} from "./utils/landmarkLayers";
import {
    clearSavedGameRecord,
    loadDisplayPreferences,
    loadSavedState,
    saveDisplayPreferences,
    saveState,
    suspendLocalSaves,
    type SavedState,
} from "./utils/saveState";
import {
    appendArchive,
    archiveGame,
    deleteArchive,
    formatArchiveDate,
    formatArchiveRemaining,
    loadArchives,
    restoreGameSnapshot,
    saveArchives,
    clearLocalData,
    type GameArchive,
} from "./utils/gameArchives";
import { loadAskHintDismissed, saveAskHintDismissed } from "./utils/uiPreferences";
import { useDelayedSave } from "./utils/localPersistence";
import {
    loadSupervisorDistricts,
    supervisorDistrictsUrl,
} from "./utils/supervisorDistricts";
import Line from "./components/Line/Line";
import type { FeatureCollection } from "geojson";
import AnswerSummary from "./components/AnswerSummary/AnswerSummary";
import CluePanel from "./components/CluePanel/CluePanel";
import MapCrosshair from "./components/MapCrosshair/MapCrosshair";
import SeekerNav from "./components/SeekerNav/SeekerNav";
import SeekerPanel from "./components/SeekerPanel/SeekerPanel";
import AskPanel, { type DraftSummary, type QuestionKind } from "./components/SeekerPanel/AskPanel";
import LayersPanel from "./components/SeekerPanel/LayersPanel";
import MatchingPanel from "./components/SeekerPanel/MatchingPanel";
import PendingQuestionPanel from "./components/SeekerPanel/PendingPanel";
import ThermometerPanel, {
    type ThermometerEndpoint,
} from "./components/SeekerPanel/ThermometerPanel";
import RemainingAreaBadge from "./components/RemainingAreaBadge/RemainingAreaBadge";
import {
    areaBounds, areaContains, clueArea, parseRadarRadius, polygonArea, radarArea,
    remainingFraction, searchAreaForClues,
    type Area, type Clue, type CluePoint,
} from "./utils/clues";
import { buildClueHistory } from "./utils/clueHistory";
import {
    applyQuestionEdit,
    matchingEditState,
    thermometerEditState,
} from "./utils/clueEdits";
import { buildClueBoundaries } from "./utils/clueBoundaries";
import {
    clearQuestionDraft,
    loadQuestionDraft,
    sameQuestionDraft,
    saveQuestionDraft,
    type QuestionDraft,
    type RadarDraft,
} from "./utils/questionDraft";
import {
    candidateForSelection,
    landmarkSourceKey,
    nearestCandidate,
    type MatchingCandidate,
} from "./utils/landmarkMatching";
import {
    districtCandidate,
    districtCandidateForSelection,
} from "./utils/districtMatching";
import { createMatchingMetadata } from "./utils/matchingMetadata";
import {
    previewQuestionOutcomes,
    recordQuestionAnswer,
    undoQuestionAnswer,
    type AnswerRecord,
    type ConfiguredQuestion,
    type QuestionAnswer,
} from "./utils/questionOutcome";
import {
    addPendingQuestion,
    answerPendingQuestion,
    pendingQuestionTitle,
    removePendingQuestion,
    restorePendingQuestion,
    type PendingQuestion,
} from "./utils/pendingQuestions";
import {
    readMapCenter,
    useCrosshairPlacement,
    useLiveLocation,
    useOpeningLocation,
} from "./utils/pointPlacement";
import {
    clearActiveWalk,
    loadActiveWalk,
    sameActiveWalk,
    saveActiveWalk,
    walkProgressFraction,
    walkProgressMiles,
    walkReachedTarget,
    walkWithLocation,
    type ActiveWalk,
} from "./utils/liveWalk";
import {
    loadPlayableArea,
    playableAreaUrl,
} from "./utils/playableArea";
import { revealOffset } from "./utils/mapViewport";
import {
    DEFAULT_THERMOMETER_TARGET,
    parseThermometerTarget,
    sameThermometerPoint,
    thermometerDistanceMiles,
    thermometerQuestion,
    thermometerSides,
} from "./utils/thermometerQuestion";

export { MapStatus };
export type { MapStatusType };

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN as string;

const mapboxLightStyle = "mapbox://styles/mapbox/streets-v12";
const mapboxDarkStyle = "mapbox://styles/mapbox/dark-v10";
const DEFAULT_RADAR_RADIUS = "1";
const REMAINING_AREA_COLOR = "#168579";
const ELIMINATED_AREA_COLOR = "#0b0f12";
const REMOVED_AREA_OPACITY = 0.5;
const RADAR_COLOR = "#d88a27";
const THERMOMETER_START_COLOR = "#2f6fdf";
const THERMOMETER_FINISH_COLOR = "#d8382f";
const OUTCOME_COLOR = "#2f8f5b";
const MATCHING_COLOR = "#4f8fd8";
const INSPECTED_CLUE_COLOR = "#d8c88a";
const RECORDED_CLUE_BOUNDARY_HIT_LAYER = "recorded-clue-boundary-hit";
const ANSWER_SUMMARY_MS = 12_000;

const radiansPerDegree = Math.PI / 180;
const mercatorY = (latitude: number) =>
    -Math.log(Math.tan(Math.PI / 4 + latitude * radiansPerDegree / 2)) / radiansPerDegree;

// Use fixed map coordinates so rotating, zooming, or panning can't change a clue.
function voronoiCells(points: MapCoordinates[]): (CluePoint[] | null)[] {
    if (points.length === 0) return [];
    const delaunay = d3.Delaunay.from(
        points.map(({ longitude, latitude }) => [longitude, mercatorY(latitude)])
    );
    const voronoi = delaunay.voronoi([
        TOP_LEFT.longitude, mercatorY(TOP_LEFT.latitude),
        BOTTOM_RIGHT.longitude, mercatorY(BOTTOM_RIGHT.latitude),
    ]);
    return points.map((_, index) => {
        const ring = voronoi.cellPolygon(index) as [number, number][] | null;
        return ring?.map(([longitude, y]) => ({
            longitude,
            latitude: (2 * Math.atan(Math.exp(-y * radiansPerDegree)) - Math.PI / 2)
                / radiansPerDegree,
        })) ?? null;
    });
}

type RegionTarget = {
    kind: "matching" | "thermometer";
    label: string;
    sourceKey: string;
    legacyKeys: [string, string];
    area: Area;
    location: { point: CluePoint; label: string };
};

function matchesRegionAnswer(clue: Clue, target: RegionTarget, answer: Clue["answer"]): boolean {
    if (clue.kind === "radar") return false;
    if (clue.kind !== "legacy") return clue.sourceKey === target.sourceKey && clue.answer === answer;
    // A legacy "Eliminate Others" saved the complement as an exclusion.
    const [region, complement] = target.legacyKeys;
    if (clue.sourceKey === complement) return clue.answer !== answer;
    return clue.sourceKey === region && clue.answer === answer;
}

// Version 1 used endpoint names (with or without "-others") as exclusion keys.
const THERMO_POINT_NAME_PATTERN = /^tp-(\d+)(?:-others)?$/;

type PanelView = "ask" | "radar" | "clues" | "layers" | "matching" | "thermometer" | "pending";

const PANEL_TITLES: Record<Exclude<PanelView, "clues" | "pending">, { kicker: string; title: string }> = {
    ask: { kicker: "Ask", title: "New question" },
    radar: { kicker: "Ask · Radar", title: "Center & radius" },
    matching: { kicker: "Ask · Matching", title: "Landmark" },
    thermometer: { kicker: "Ask · Thermometer", title: "Walk distance" },
    layers: { kicker: "Map", title: "Layers" },
};
const QUESTION_VIEWS: ReadonlySet<PanelView> = new Set(["radar", "matching", "thermometer"]);

type AppProps = {
    toggleDarkMode: () => void;
    isDarkMode: boolean;
};

function App({ toggleDarkMode }: AppProps) {
    const theme = useTheme();
    const isDarkMode = theme.palette.mode === "dark";
    const geoControlRef = useRef<mapboxgl.GeolocateControl>(null);
    const mapRef = useRef<MapRef>(null);
    const cluePanelRef = useRef<HTMLElement>(null);
    const radarCenterPinRef = useRef<HTMLDivElement>(null);
    const [viewState, setViewState] = useState(DEFAULT_VIEW_STATE);
    const [landmarkLayers, setLandmarkLayers] = useState<LandmarkLayer[]>([]);
    const [questionCategory, setQuestionCategory] = useState<LandmarkLayer | null>(null);
    const [panelView, setPanelView] = useState<PanelView | null>(null);
    const [askHintDismissed, setAskHintDismissed] = useState(loadAskHintDismissed);
    const [focusedMarker, setFocusedMarker] = useState<MapCoordinates | null>(
        null
    );
    const [focusedLayer, setFocusedLayer] = useState<MapStatusType | null>(null);
    const [currentLocation, setCurrentLocation] = useState<CluePoint | null>(null);
    const [clues, setClues] = useState<Clue[]>([]);
    const [inspectedClueId, setInspectedClueId] = useState<string | null>(null);
    const [overlayVisible, setOverlayVisible] = useState(true);
    const [clueBoundariesVisible, setClueBoundariesVisible] = useState(true);
    // One persisted draft slot. Later question types extend its union without
    // changing the storage key or the game state.
    const [initialDraft] = useState<QuestionDraft | null>(loadQuestionDraft);
    const initialRadarDraft: RadarDraft | null =
        initialDraft?.kind === "radar" ? initialDraft : null;
    const initialThermometerDraft =
        initialDraft?.kind === "thermometer" ? initialDraft : null;
    const initialMatchingDraft = initialDraft?.kind === "matching" ? initialDraft : null;
    const [draft, setDraft] = useState<QuestionDraft | null>(initialDraft);
    // A live walk is deliberately separate from the draft slot: closing the
    // panel or configuring another question never interrupts it.
    const [activeWalk, setActiveWalk] = useState<ActiveWalk | null>(loadActiveWalk);
    const [replacingKind, setReplacingKind] = useState<QuestionKind | null>(null);
    const [questionSession, setQuestionSession] = useState(0);
    const [capturedLocation, setCapturedLocation] = useState<CluePoint | null>(null);
    // Matching keeps one search point and the landmark it proposes, including
    // an explicit override chosen from a marker.
    const [matchingAnchor, setMatchingAnchor] = useState<CluePoint | null>(
        initialMatchingDraft?.anchor ?? null
    );
    const [matchingChosenKey, setMatchingChosenKey] = useState<string | null>(
        initialMatchingDraft?.selection?.sourceKey ?? null
    );
    const [isPlacingMatching, setIsPlacingMatching] = useState(false);
    const [matchingPreviewAnswer, setMatchingPreviewAnswer] =
        useState<QuestionAnswer>("keep");
    const [radarCenter, setRadarCenter] = useState<CluePoint | null>(
        initialRadarDraft?.center ?? null
    );
    const [radarRadius, setRadarRadius] = useState(
        initialRadarDraft?.radius ?? DEFAULT_RADAR_RADIUS
    );
    const [isPlacingRadar, setIsPlacingRadar] = useState(false);
    const [editingClueId, setEditingClueId] = useState<string | null>(null);
    // A manual Thermometer walk: two fixed endpoints, a target distance, and
    // the same one persisted draft slot as every other question type.
    const [thermometerStart, setThermometerStart] = useState<CluePoint | null>(
        initialThermometerDraft?.start ?? null
    );
    const [thermometerFinish, setThermometerFinish] = useState<CluePoint | null>(
        initialThermometerDraft?.finish ?? null
    );
    const [thermometerTarget, setThermometerTarget] = useState(
        initialThermometerDraft?.target ?? DEFAULT_THERMOMETER_TARGET
    );
    const [thermometerPlacing, setThermometerPlacing] =
        useState<ThermometerEndpoint | null>(null);
    const [thermometerError, setThermometerError] = useState<string | null>(null);
    const [thermometerPreviewAnswer, setThermometerPreviewAnswer] =
        useState<QuestionAnswer>("keep");
    const crosshairMode = useCrosshairPlacement();
    const [highlightMyPolygon, setHighlightMyPolygon] = useState(false);
    // TODO: remove in favor of focusedMarker
    const [showPopup, setShowPopup] = useState(false);
    const [supDistrictData, setSupDistrictData] =
        useState<FeatureCollection | null>(null);
    const [playableArea, setPlayableArea] = useState<Area | null>(null);

    const [thermometerPairs, setThermometerPairs] = useState<
        Array<{
            id: string;
            pointA: MapCoordinates;
            pointB: MapCoordinates;
            length: number;
        }>
    >([]);
    const [isPlacingThermometer, setIsPlacingThermometer] = useState(false);
    const [thermometerFirstPoint, setThermometerFirstPoint] =
        useState<MapCoordinates | null>(null);
    const [thermometerLength, setThermometerLength] = useState<number>(1);
    const [thermometerPreview, setThermometerPreview] =
        useState<MapCoordinates | null>(null);
    const visibleLayers = useMemo(
        () => withTemporaryLayer(landmarkLayers, questionCategory),
        [landmarkLayers, questionCategory]
    );
    const layerGroups = useMemo(
        () => visibleLayers.map((layer) => {
            const points = [...landmarkCoordinates(layer)];
            return { layer, points, cells: voronoiCells(points) };
        }),
        [visibleLayers]
    );
    const thermometerCells = useMemo(
        () => thermometerPairs.map(({ pointA, pointB }) => voronoiCells([pointA, pointB])),
        [thermometerPairs]
    );
    const { area: searchArea } = useMemo(
        () => playableArea
            ? searchAreaForClues(clues, playableArea)
            : { area: null, conflictClueId: null },
        [clues, playableArea]
    );
    // Impacts follow answer order, independent of the newest-first log order.
    const clueHistory = useMemo(
        () => playableArea ? buildClueHistory(clues, playableArea) : null,
        [clues, playableArea]
    );
    // The first chronological answer that emptied the area owns the conflict;
    // a later answer is never blamed just because it is most recent.
    const conflictCauseId = clueHistory?.conflictClueId ?? null;
    const conflictingClueIds = clueHistory?.conflictingClueIds ?? [];
    const inspectedClue = inspectedClueId === null
        ? null
        : clues.find((clue) => clue.id === inspectedClueId) ?? null;
    const editingClue = editingClueId === null
        ? null
        : clues.find((clue) => clue.id === editingClueId) ?? null;
    const editingRadarId = editingClue?.kind === "radar" ? editingClue.id : null;
    const inspectedClueArea = inspectedClue && playableArea
        ? clueArea(inspectedClue, playableArea)
        : null;
    const previewClues = useMemo(
        () => editingClueId === null
            ? clues
            : clues.filter((clue) => clue.id !== editingClueId),
        [clues, editingClueId]
    );
    const recordedClueBoundaries = useMemo(
        () => playableArea ? buildClueBoundaries(clues, playableArea) : null,
        [clues, playableArea]
    );
    const hasActiveClues = clues.some(({ enabled }) => enabled);
    const remaining = useMemo(
        () => playableArea ? remainingFraction(playableArea, searchArea) : null,
        [playableArea, searchArea]
    );
    const eliminatedArea = useMemo(() => {
        // The boundary itself measures the whole city, so it is not clipped.
        if (!playableArea || !searchArea) return null;
        return turf.difference(
            turf.featureCollection([
                turf.feature(playableArea),
                turf.feature(searchArea),
            ])
        )?.geometry ?? null;
    }, [playableArea, searchArea]);
    const radarRadiusMiles = parseRadarRadius(radarRadius);
    const radarPreview = useMemo(
        () => radarCenter && radarRadiusMiles !== null && playableArea
            ? radarArea(radarCenter, radarRadiusMiles, playableArea)
            : null,
        [radarCenter, radarRadiusMiles, playableArea]
    );
    const [radarPreviewAnswer, setRadarPreviewAnswer] =
        useState<QuestionAnswer>("keep");
    // Questions waiting for a reply live beside the clues. They are part of the
    // saved game but never constrain the search until answered.
    const [pendingQuestions, setPendingQuestions] = useState<PendingQuestion[]>([]);
    const [viewingPendingId, setViewingPendingId] = useState<string | null>(null);
    const [answerSummary, setAnswerSummary] = useState<AnswerRecord | null>(null);
    // Set only when the summary came from a pending question, so Undo also
    // puts that question back into the queue.
    const [undoRestoresPending, setUndoRestoresPending] =
        useState<PendingQuestion | null>(null);
    const radarQuestion = useMemo<ConfiguredQuestion | null>(
        () => radarCenter && radarRadiusMiles !== null
            ? { kind: "radar", center: radarCenter, radiusMiles: radarRadiusMiles }
            : null,
        [radarCenter, radarRadiusMiles]
    );
    const radarOutcomes = useMemo(() => {
        if (!radarQuestion || !playableArea) return null;
        // Editing a clue previews the recalculation without its old version.
        return previewQuestionOutcomes(radarQuestion, previewClues, playableArea);
    }, [radarQuestion, playableArea, previewClues]);
    const radarOutcomeArea = panelView === "radar" && radarOutcomes
        ? radarOutcomes[radarPreviewAnswer].area
        : null;

    // A live walk owns its fixed start and target, so panel fields and map
    // geometry read the walk while it exists and the manual draft otherwise.
    // Correcting a recorded clue borrows the same fields without touching the
    // walk or any open draft.
    const editingThermometer = editingClue?.kind === "thermometer" ? editingClue : null;
    const thermometerStartPoint = editingThermometer
        ? thermometerStart
        : activeWalk ? activeWalk.start : thermometerStart;
    const thermometerFinishPoint = editingThermometer
        ? thermometerFinish
        : activeWalk ? activeWalk.finish : thermometerFinish;
    const thermometerTargetValue = editingThermometer
        ? thermometerTarget
        : activeWalk ? activeWalk.target : thermometerTarget;
    const thermometerTargetMiles = parseThermometerTarget(thermometerTargetValue);
    const thermometerMiles = thermometerStartPoint && thermometerFinishPoint
        ? thermometerDistanceMiles(thermometerStartPoint, thermometerFinishPoint)
        : null;
    const thermometerCoincident = thermometerStartPoint !== null &&
        thermometerFinishPoint !== null &&
        sameThermometerPoint(thermometerStartPoint, thermometerFinishPoint);
    const thermometerSideAreas = useMemo(
        () => thermometerStartPoint && thermometerFinishPoint
            ? thermometerSides(thermometerStartPoint, thermometerFinishPoint)
            : null,
        [thermometerStartPoint, thermometerFinishPoint]
    );
    const thermometer = useMemo<ConfiguredQuestion | null>(
        () => thermometerStartPoint && thermometerFinishPoint && thermometerTargetMiles !== null
            ? thermometerQuestion(
                thermometerStartPoint,
                thermometerFinishPoint,
                thermometerTargetMiles
            )
            : null,
        [thermometerStartPoint, thermometerFinishPoint, thermometerTargetMiles]
    );
    const thermometerOutcomes = useMemo(() => {
        if (!thermometer || !playableArea) return null;
        return previewQuestionOutcomes(thermometer, previewClues, playableArea);
    }, [thermometer, playableArea, previewClues]);
    const thermometerOutcomeArea = panelView === "thermometer" && thermometerOutcomes
        ? thermometerOutcomes[thermometerPreviewAnswer].area
        : null;
    const thermometerPanelError = thermometerError ??
        (thermometerCoincident
            ? "Start and finish must be different points."
            : null);
    const liveWalkProgress = activeWalk ? walkProgressMiles(activeWalk) : null;
    const liveWalkFraction = activeWalk ? walkProgressFraction(activeWalk) : null;
    const liveWalkReachedTarget = activeWalk ? walkReachedTarget(activeWalk) : false;
    const canStartWalk = activeWalk === null &&
        editingClueId === null &&
        thermometerStart !== null &&
        thermometerTargetMiles !== null;
    const canConfirmWalkFinish = activeWalk !== null &&
        !activeWalk.finishConfirmed &&
        activeWalk.finish !== null &&
        !thermometerCoincident;
    const canAnswerThermometer = thermometer !== null &&
        thermometerTargetMiles !== null &&
        !thermometerCoincident &&
        thermometerPlacing === null &&
        thermometerPanelError === null &&
        (activeWalk === null || activeWalk.finishConfirmed);

    // A live walk reacquires location whenever it is active, including after a
    // reload, and keeps tracking while other panels are in use.
    const { point: walkLocation, status: walkLocationStatus } =
        useLiveLocation(activeWalk !== null);
    const trackedWalkLocation = walkLocation ?? currentLocation;
    const matchingGroup = useMemo(
        () => questionCategory === null
            ? null
            : layerGroups.find(({ layer }) => layer === questionCategory) ?? null,
        [layerGroups, questionCategory]
    );
    const matchingIsDistrict = questionCategory === MapStatus.SUPERVISOR_DISTRICTS;
    const matchingNearest = useMemo<MatchingCandidate | null>(() => {
        // Districts are selected by containment; there is no nearest feature.
        if (matchingIsDistrict) {
            return supDistrictData
                ? districtCandidate(supDistrictData.features, matchingAnchor)
                : null;
        }
        return matchingGroup
            ? nearestCandidate(
                matchingGroup.layer,
                matchingGroup.points,
                matchingGroup.cells,
                matchingAnchor
            )
            : null;
    }, [matchingIsDistrict, supDistrictData, matchingAnchor, matchingGroup]);
    const matchingSelection = useMemo<MatchingCandidate | null>(() => {
        if (matchingIsDistrict) {
            if (matchingChosenKey === null) return matchingNearest;
            return supDistrictData
                ? districtCandidateForSelection(
                    supDistrictData.features,
                    matchingAnchor,
                    matchingChosenKey
                ) ?? matchingNearest
                : matchingNearest;
        }
        if (!matchingGroup || matchingChosenKey === null) return matchingNearest;
        // An override survives reloads but never outlives its category: fall
        // back to the nearest landmark when the saved marker is gone.
        return candidateForSelection(
            matchingGroup.layer,
            matchingGroup.points,
            matchingGroup.cells,
            matchingAnchor,
            matchingChosenKey
        ) ?? matchingNearest;
    }, [
        matchingIsDistrict,
        supDistrictData,
        matchingGroup,
        matchingAnchor,
        matchingChosenKey,
        matchingNearest,
    ]);
    const matchingIsOverridden = matchingSelection !== null &&
        (matchingNearest === null ||
            matchingSelection.sourceKey !== matchingNearest.sourceKey);
    const matchingQuestion = useMemo<ConfiguredQuestion | null>(
        () => matchingSelection
            ? {
                kind: "matching",
                area: matchingSelection.area,
                label: matchingSelection.label,
                sourceKey: matchingSelection.sourceKey,
                location: matchingAnchor
                    ? { point: matchingAnchor, label: "Search point" }
                    : undefined,
                matching: createMatchingMetadata({
                    category: matchingSelection.layer,
                    sourceKey: matchingSelection.sourceKey,
                    label: matchingSelection.label,
                    anchor: matchingAnchor,
                }),
            }
            : null,
        [matchingSelection, matchingAnchor]
    );
    const matchingOutcomes = useMemo(
        () => matchingQuestion && playableArea
            ? previewQuestionOutcomes(matchingQuestion, previewClues, playableArea)
            : null,
        [matchingQuestion, playableArea, previewClues]
    );
    const matchingOutcomeArea = panelView === "matching" && matchingOutcomes
        ? matchingOutcomes[matchingPreviewAnswer].area
        : null;

    const { status: locationStatus } = useOpeningLocation({
        active: panelView === "radar" && editingRadarId === null,
        session: questionSession,
        hasPoint: radarCenter !== null,
        knownPoint: currentLocation,
        onLocated: (point) => {
            setCapturedLocation(point);
            // A manual pick wins: only fill an empty center with a GPS fix.
            setRadarCenter((current) => current ?? point);
        },
    });

    const { status: thermometerLocationStatus } = useOpeningLocation({
        active: panelView === "thermometer" && editingClueId === null,
        session: questionSession,
        hasPoint: activeWalk !== null || thermometerStart !== null,
        knownPoint: currentLocation,
        onLocated: (point) => {
            // The start is captured once and can be re-placed manually; the
            // finish is never taken from GPS.
            setThermometerStart((current) => current ?? point);
        },
    });

    const { status: matchingLocationStatus } = useOpeningLocation({
        active: panelView === "matching" && editingClueId === null,
        session: questionSession,
        hasPoint: matchingAnchor !== null,
        knownPoint: currentLocation,
        onLocated: (point) => {
            // A manual point is captured above; this only fills an empty anchor.
            setMatchingAnchor((current) => current ?? point);
        },
    });

    useEffect(() => {
        // Only the new-question form writes the draft. Editing an existing clue
        // borrows the same fields but must never replace saved work.
        if (panelView !== "radar" || editingClueId !== null) return;
        const next: QuestionDraft | null =
            radarCenter === null && radarRadius === DEFAULT_RADAR_RADIUS
                ? null
                : { kind: "radar", center: radarCenter, radius: radarRadius };
        if (sameQuestionDraft(draft, next)) return;
        if (next) {
            saveQuestionDraft(next);
            setDraft(next);
        } else if (draft?.kind === "radar") {
            clearQuestionDraft();
            setDraft(null);
        }
    }, [panelView, editingClueId, radarCenter, radarRadius, draft]);

    useEffect(() => {
        if (!activeWalk || !trackedWalkLocation) return;
        const next = walkWithLocation(activeWalk, trackedWalkLocation);
        if (sameActiveWalk(next, activeWalk)) return;
        saveActiveWalk(next);
        setActiveWalk(next);
    }, [activeWalk, trackedWalkLocation]);

    useEffect(() => {
        if (panelView !== "thermometer" || activeWalk || editingClueId !== null) return;
        const next: QuestionDraft | null =
            thermometerStart === null &&
            thermometerFinish === null &&
            thermometerTarget === DEFAULT_THERMOMETER_TARGET
                ? null
                : {
                    kind: "thermometer",
                    start: thermometerStart,
                    finish: thermometerFinish,
                    target: thermometerTarget,
                };
        if (sameQuestionDraft(draft, next)) return;
        if (next) {
            saveQuestionDraft(next);
            setDraft(next);
        } else if (draft?.kind === "thermometer") {
            clearQuestionDraft();
            setDraft(null);
        }
    }, [panelView, activeWalk, editingClueId, thermometerStart, thermometerFinish, thermometerTarget, draft]);

    useEffect(() => {
        if (panelView !== "matching" || editingClueId !== null) return;
        const selection = matchingSelection
            ? {
                sourceKey: matchingSelection.sourceKey,
                label: matchingSelection.label,
                point: matchingSelection.point,
            }
            : null;
        const next: QuestionDraft | null =
            questionCategory === null && matchingAnchor === null && selection === null
                ? null
                : {
                    kind: "matching",
                    category: questionCategory,
                    anchor: matchingAnchor,
                    selection,
                };
        if (sameQuestionDraft(draft, next)) return;
        if (next) saveQuestionDraft(next);
        else clearQuestionDraft();
        setDraft(next);
    }, [panelView, editingClueId, questionCategory, matchingAnchor, matchingSelection, draft]);

    useEffect(() => {
        if (!radarCenter) return;

        let frame = 0;
        const reveal = () => {
            const map = mapRef.current;
            const pin = radarCenterPinRef.current;
            if (!map || !pin) return;

            const viewport = map.getContainer().getBoundingClientRect();
            const marker = pin.getBoundingClientRect();
            // Include the toolbar and any conflict banner in the obstructed area.
            const panel = cluePanelRef.current?.getBoundingClientRect();
            const offset = revealOffset({ marker, panel, viewport });
            if (offset.x === 0 && offset.y === 0) return;

            // Pan the camera just enough to move the pin by `offset`. The
            // pin's own geographic coordinate is not changed.
            const center = map.unproject([
                viewport.width / 2 - offset.x,
                viewport.height / 2 - offset.y,
            ]);
            setViewState((current) => ({
                ...current,
                longitude: center.lng,
                latitude: center.lat,
            }));
        };

        // Wait two frames so a panel that expands in response to the same
        // click has its final bounds before measuring.
        frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(reveal);
        });
        return () => cancelAnimationFrame(frame);
    }, [radarCenter, panelView]);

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
        const saved = loadSavedState();
        const preferences = loadDisplayPreferences();
        setArchives(loadArchives());
        if (preferences) {
            setLandmarkLayers(normalizeLandmarkLayers(preferences.landmarkLayers));
            setClueBoundariesVisible(preferences.clueBoundariesVisible);
            setOverlayVisible(preferences.overlayVisible);
            setHighlightMyPolygon(preferences.highlightMyPolygon);
            setViewState(preferences.viewState);
        }
        if (!saved) return;
        applySavedGame(saved);
    }, []);

    useEffect(() => {
        if (!isPlacingThermometer) {
            setThermometerFirstPoint(null);
            setThermometerPreview(null);
        }
    }, [isPlacingThermometer]);

    useEffect(() => {
        // Activate as soon as the control is loaded
        geoControlRef.current?.trigger();
    }, [geoControlRef.current]);

    const gameState = useMemo(
        () => ({ clues, thermometerPairs, pendingQuestions }),
        [clues, thermometerPairs, pendingQuestions]
    );
    const preferences = useMemo(() => ({
        isDarkMode,
        mapStatus: landmarkLayers[0] ?? MapStatus.NONE,
        landmarkLayers,
        overlayVisible,
        clueBoundariesVisible,
        highlightMyPolygon,
        viewState,
    }), [isDarkMode, landmarkLayers, overlayVisible, clueBoundariesVisible, highlightMyPolygon, viewState]);
    // Display preferences are saved separately from the game, and both flush
    // their latest value when the page is hidden or closed.
    useDelayedSave(gameState, saveState);
    useDelayedSave(preferences, saveDisplayPreferences);

    useEffect(() => {
        if (!answerSummary) return;
        const timer = window.setTimeout(() => {
            setAnswerSummary(null);
            setUndoRestoresPending(null);
        }, ANSWER_SUMMARY_MS);
        return () => window.clearTimeout(timer);
    }, [answerSummary]);

    useEffect(() => {
        // Deleting or replacing the inspected clue must clear its map highlight.
        if (inspectedClueId !== null && !clues.some((clue) => clue.id === inspectedClueId)) {
            setInspectedClueId(null);
        }
        // A clue cannot stay in an editor after it has been deleted or replaced.
        if (editingClueId !== null && !clues.some((clue) => clue.id === editingClueId)) {
            setEditingClueId(null);
        }
    }, [clues, inspectedClueId, editingClueId]);

    useEffect(() => {
        setShowPopup(false);
        setFocusedMarker(null);
    }, [visibleLayers]);

    function getRegionTarget(
        point: MapCoordinates,
        layer: MapStatusType | null
    ): RegionTarget | null {
        const thermometerIndex = thermometerPairs.findIndex(({ pointA, pointB }) =>
            point === pointA || point === pointB
        );
        if (thermometerIndex !== -1) {
            const pair = thermometerPairs[thermometerIndex];
            const endpoint = point === pair.pointA ? 0 : 1;
            const cell = thermometerCells[thermometerIndex][endpoint];
            const area = cell && polygonArea(cell);
            if (!area) return null;
            return {
                kind: "thermometer",
                label: `T${thermometerIndex + 1} · ${endpoint === 0 ? "Start" : "Finish"}`,
                sourceKey: `thermometer:${pair.id}:${endpoint}`,
                legacyKeys: [point.name || "no name", `${point.name}-others`],
                area,
                location: { point: pair.pointB, label: "Finish" },
            };
        }

        const location = currentLocation
            ? { point: currentLocation, label: "Logged location" }
            : { point, label: "Map reference" };

        if (layer === MapStatus.SUPERVISOR_DISTRICTS) {
            const geometry = supDistrictData?.features.find(({ properties }) =>
                String(properties?.sup_dist_num) === point.name
            )?.geometry;
            if (geometry?.type !== "Polygon" && geometry?.type !== "MultiPolygon") return null;
            const sourceKey = `district-${point.name}`;
            return {
                kind: "matching",
                label: `District ${point.name}`,
                sourceKey,
                legacyKeys: [sourceKey, `${sourceKey}-others`],
                area: geometry,
                location,
            };
        }

        const group = layerGroups.find((candidate) => candidate.layer === layer);
        const index = group?.points.indexOf(point) ?? -1;
        const cell = index >= 0 ? group?.cells[index] : null;
        const area = cell && polygonArea(cell);
        if (!area) return null;
        return {
            kind: "matching",
            label: point.name || "Landmark",
            sourceKey: `landmark:${layer}:${point.longitude}:${point.latitude}`,
            legacyKeys: [point.name || "no name", `${point.name}-others`],
            area,
            location,
        };
    }

    const focusedTarget = focusedMarker && getRegionTarget(focusedMarker, focusedLayer);

    function toggleRegionClue(answer: Clue["answer"]) {
        if (!focusedTarget) return;
        const { kind, label, area, sourceKey, location } = focusedTarget;
        const newClue: Clue = {
            id: crypto.randomUUID(), kind, label, area, sourceKey, location, answer, enabled: true,
            answeredAt: new Date().toISOString(),
        };
        setClues((current) => {
            if (current.some((clue) => clue.enabled && matchesRegionAnswer(clue, focusedTarget, answer))) {
                return current.filter((clue) => !clue.enabled || !matchesRegionAnswer(clue, focusedTarget, answer));
            }
            const existing = current.find((clue) => matchesRegionAnswer(clue, focusedTarget, answer));
            if (!existing) return [...current, newClue];
            return current.map((clue) => clue === existing ? { ...clue, enabled: true } : clue);
        });
        setFocusedMarker(null);
        setFocusedLayer(null);
        setShowPopup(false);
        setQuestionCategory(null);
    }

    function saveRadar(answer: Clue["answer"]) {
        if (!radarCenter || radarRadiusMiles === null) return;
        if (editingClue?.kind === "radar") {
            finishClueEdit(applyQuestionEdit(
                editingClue,
                { kind: "radar", center: radarCenter, radiusMiles: radarRadiusMiles },
                answer
            ));
            return;
        }
        if (!radarQuestion || !playableArea) return;

        // The answer is recorded through the same preview deduction, then the
        // panel closes to the map with a brief result and Undo.
        const { clues: next, record } = recordQuestionAnswer(
            radarQuestion,
            clues,
            playableArea,
            answer
        );
        setClues(next);
        setAnswerSummary(record);
        setUndoRestoresPending(null);
        clearQuestionDraft();
        setDraft(null);
        cancelRadar();
        setRadarPreviewAnswer("keep");
        setQuestionCategory(null);
        setPanelView(null);
    }

    /** Freeze the configured Radar question without recording an answer. */
    function setAsideRadar() {
        if (!radarQuestion) return;
        setPendingQuestions((current) => addPendingQuestion(current, radarQuestion));
        clearQuestionDraft();
        setDraft(null);
        cancelRadar();
        setRadarPreviewAnswer("keep");
        setQuestionCategory(null);
        setPanelView(null);
    }

    function openPending(id: string) {
        if (!pendingQuestions.some((question) => question.id === id)) return;
        setViewingPendingId(id);
        setQuestionCategory(null);
        setPanelView("pending");
    }

    function discardPending(id: string) {
        setPendingQuestions((current) => removePendingQuestion(current, id));
        if (viewingPendingId === id) {
            setViewingPendingId(null);
            setPanelView(null);
        }
    }

    function answerPending(id: string, answer: QuestionAnswer) {
        if (!playableArea) return;
        const result = answerPendingQuestion(
            pendingQuestions,
            id,
            clues,
            playableArea,
            answer
        );
        if (!result) return;
        const answered = pendingQuestions.find((question) => question.id === id) ?? null;
        setPendingQuestions(result.pending);
        setClues(result.clues);
        setAnswerSummary(result.record);
        setUndoRestoresPending(answered);
        setViewingPendingId(null);
        setQuestionCategory(null);
        setPanelView(null);
    }

    function undoAnswer() {
        if (!answerSummary) return;
        setClues((current) => undoQuestionAnswer(current, answerSummary));
        if (undoRestoresPending) {
            setPendingQuestions((current) =>
                restorePendingQuestion(current, undoRestoresPending)
            );
        }
        setAnswerSummary(null);
        setUndoRestoresPending(null);
    }

    function resetMatchingQuestion() {
        setQuestionCategory(null);
        setMatchingAnchor(null);
        setMatchingChosenKey(null);
        setIsPlacingMatching(false);
        setMatchingPreviewAnswer("keep");
    }

    function saveMatching(answer: Clue["answer"]) {
        if (!matchingQuestion || !playableArea || isPlacingMatching) return;
        // The answer goes through the same preview deduction the map uses, so
        // the recorded territory cannot drift from the shown region.
        const { clues: next, record } = recordQuestionAnswer(
            matchingQuestion,
            clues,
            playableArea,
            answer
        );
        setClues(next);
        setAnswerSummary(record);
        clearQuestionDraft();
        setDraft(null);
        resetMatchingQuestion();
        setPanelView(null);
    }

    function cancelRadar() {
        setRadarCenter(null);
        setRadarRadius(DEFAULT_RADAR_RADIUS);
        setIsPlacingRadar(false);
    }

    /** Clear only the borrowed editor fields; saved drafts and walks stay put. */
    function resetClueEditFields() {
        setEditingClueId(null);
        setRadarCenter(null);
        setRadarRadius(DEFAULT_RADAR_RADIUS);
        setIsPlacingRadar(false);
        setQuestionCategory(null);
        setMatchingAnchor(null);
        setMatchingChosenKey(null);
        setIsPlacingMatching(false);
        setMatchingPreviewAnswer("keep");
        setThermometerStart(null);
        setThermometerFinish(null);
        setThermometerTarget(DEFAULT_THERMOMETER_TARGET);
        setThermometerPlacing(null);
        setThermometerError(null);
        setThermometerPreviewAnswer("keep");
    }

    /** Persist an in-place correction without moving the answer in history. */
    function finishClueEdit(updated: Clue) {
        setClues((current) => current.map((clue) =>
            clue.id === updated.id ? updated : clue
        ));
        resetClueEditFields();
        setInspectedClueId(updated.id);
        setPanelView("clues");
    }

    function cancelClueEdit() {
        resetClueEditFields();
        setPanelView("clues");
    }

    function saveMatchingEdits() {
        if (editingClue?.kind !== "matching" || !matchingQuestion) return;
        finishClueEdit(applyQuestionEdit(editingClue, matchingQuestion));
    }

    function saveThermometerEdits() {
        if (editingClue?.kind !== "thermometer" || !thermometer) return;
        finishClueEdit(applyQuestionEdit(editingClue, thermometer));
    }

    function resetThermometerQuestion() {
        setThermometerStart(null);
        setThermometerFinish(null);
        setThermometerTarget(DEFAULT_THERMOMETER_TARGET);
        setThermometerPlacing(null);
        setThermometerError(null);
        setThermometerPreviewAnswer("keep");
    }

    /**
     * Promote a configured start and target into a live walk. The walk then
     * lives outside the draft slot, so another question can use the draft
     * without interrupting the walk.
     */
    function startThermometerWalk() {
        if (!canStartWalk || !thermometerStart || thermometerTargetMiles === null) return;
        const next: ActiveWalk = {
            start: { ...thermometerStart },
            target: thermometerTarget,
            finish: trackedWalkLocation ? { ...trackedWalkLocation } : null,
            finishSource: "live",
            finishConfirmed: false,
        };
        saveActiveWalk(next);
        setActiveWalk(next);
        clearQuestionDraft();
        setDraft(null);
        resetThermometerQuestion();
    }

    function confirmThermometerFinish() {
        if (!activeWalk || !canConfirmWalkFinish) return;
        const next = { ...activeWalk, finishConfirmed: true };
        saveActiveWalk(next);
        setActiveWalk(next);
        setThermometerError(null);
    }

    /** Hand the finish back to the seeker without silently re-confirming it. */
    function adjustThermometerFinish() {
        if (!activeWalk) return;
        const next = {
            ...activeWalk,
            finishConfirmed: false,
            finishSource: "manual" as const,
        };
        saveActiveWalk(next);
        setActiveWalk(next);
        setThermometerPlacing(null);
        setThermometerError(null);
    }

    /** Cancelling removes only the walk; a separate draft stays untouched. */
    function cancelThermometerWalk() {
        clearActiveWalk();
        setActiveWalk(null);
        setThermometerPlacing(null);
        setThermometerError(null);
        setThermometerPreviewAnswer("keep");
    }

    function setThermometerEndpointPlacement(endpoint: ThermometerEndpoint | null) {
        if (endpoint) {
            setIsPlacingRadar(false);
            setIsPlacingThermometer(false);
            setFocusedMarker(null);
            setShowPopup(false);
        }
        setThermometerPlacing(endpoint);
        setThermometerError(null);
    }

    function placeThermometerEndpoint(point: CluePoint) {
        const endpoint = thermometerPlacing;
        if (!endpoint) return;
        if (activeWalk && editingClue?.kind !== "thermometer") {
            // A live walk keeps its start fixed; only the finish may be
            // corrected, and a manual correction still needs confirming.
            if (endpoint !== "finish") return;
            if (sameThermometerPoint(point, activeWalk.start)) {
                setThermometerError("Start and finish must be different points.");
                return;
            }
            const next = {
                ...activeWalk,
                finish: { ...point },
                finishSource: "manual" as const,
                finishConfirmed: false,
            };
            saveActiveWalk(next);
            setActiveWalk(next);
            setThermometerPlacing(null);
            setThermometerError(null);
            return;
        }
        const other = endpoint === "start" ? thermometerFinish : thermometerStart;
        if (other && sameThermometerPoint(point, other)) {
            setThermometerError("Start and finish must be different points.");
            return;
        }
        if (endpoint === "start") setThermometerStart(point);
        else setThermometerFinish(point);
        setThermometerPlacing(null);
        setThermometerError(null);
    }

    function confirmThermometerCrosshair() {
        mapRef.current?.stop();
        const point = readMapCenter(mapRef.current);
        if (!point) return;
        placeThermometerEndpoint(point);
    }

    function saveThermometer(answer: QuestionAnswer) {
        if (!thermometer || !playableArea || !canAnswerThermometer) return;
        // Hotter keeps the finish side, Colder excludes it. The shared record
        // seam produces the same deduction the preview showed.
        const { clues: next, record } = recordQuestionAnswer(
            thermometer,
            clues,
            playableArea,
            answer
        );
        setClues(next);
        setAnswerSummary(record);
        setUndoRestoresPending(null);
        clearQuestionDraft();
        setDraft(null);
        clearActiveWalk();
        setActiveWalk(null);
        resetThermometerQuestion();
        setQuestionCategory(null);
        setPanelView(null);
    }

    /** Freeze a confirmed walk as awaiting answer, then clear its live state. */
    function setAsideThermometer() {
        if (!thermometer || !canAnswerThermometer) return;
        setPendingQuestions((current) => addPendingQuestion(current, thermometer));
        clearQuestionDraft();
        setDraft(null);
        clearActiveWalk();
        setActiveWalk(null);
        resetThermometerQuestion();
        setQuestionCategory(null);
        setPanelView(null);
    }

    function discardThermometerDraft() {
        discardDraft(true);
    }

    function discardDraft(closePanelAfter: boolean) {
        clearQuestionDraft();
        setDraft(null);
        setReplacingKind(null);
        setEditingClueId(null);
        setCapturedLocation(null);
        setRadarCenter(null);
        setRadarRadius(DEFAULT_RADAR_RADIUS);
        setIsPlacingRadar(false);
        resetThermometerQuestion();
        setQuestionCategory(null);
        setMatchingAnchor(null);
        setMatchingChosenKey(null);
        setIsPlacingMatching(false);
        setMatchingPreviewAnswer("keep");
        if (closePanelAfter) setPanelView(null);
    }

    function setRadarPlacement(placing: boolean) {
        if (placing) {
            setIsPlacingThermometer(false);
            setThermometerPlacing(null);
            setIsPlacingMatching(false);
            setFocusedMarker(null);
            setShowPopup(false);
        }
        setIsPlacingRadar(placing);
    }

    function setMatchingPlacement(placing: boolean) {
        if (placing) {
            setIsPlacingRadar(false);
            setIsPlacingThermometer(false);
            setFocusedMarker(null);
            setShowPopup(false);
        }
        setIsPlacingMatching(placing);
    }

    function moveMatchingPoint(point: CluePoint) {
        // An intentional move recalculates the proposal; a marker override
        // belongs to the old point and must not silently label the new one.
        setMatchingAnchor(point);
        setMatchingChosenKey(null);
        setIsPlacingMatching(false);
    }

    function chooseMatchingCategory(category: MapStatusType) {
        setQuestionCategory(isLandmarkLayer(category) ? category : null);
        setMatchingChosenKey(null);
        setMatchingPreviewAnswer("keep");
    }

    /**
     * Tapping a district while Matching is open chooses it directly. The
     * search point stays where the seeker put it, so the choice is a visible
     * correction rather than a new distance measurement.
     */
    function selectMatchingDistrict(point: CluePoint) {
        if (!supDistrictData) return;
        const candidate = districtCandidate(supDistrictData.features, point);
        if (!candidate) return;
        setMatchingAnchor((current) => current ?? point);
        setMatchingChosenKey(candidate.sourceKey);
        setIsPlacingMatching(false);
    }

    const editedRadar = editingClue?.kind === "radar" ? editingClue : null;
    /**
     * Open the shared editor for any recorded question. Each editor borrows
     * that question type's form while leaving the saved draft and live walk
     * untouched; only Save writes a corrected clue back.
     */
    function editClue(clue: Clue) {
        setEditingClueId(clue.id);
        setInspectedClueId(clue.id);
        setReplacingKind(null);
        if (clue.kind === "radar") {
            setRadarCenter(clue.center);
            setRadarRadius(String(clue.radiusMiles));
            setRadarPlacement(true);
            setPanelView("radar");
            return;
        }
        if (clue.kind === "matching") {
            const state = matchingEditState(clue);
            setQuestionCategory(
                state.category !== null && isLandmarkLayer(state.category)
                    ? state.category
                    : null
            );
            setMatchingAnchor(state.anchor);
            setMatchingChosenKey(state.sourceKey);
            setMatchingPreviewAnswer(clue.answer);
            setIsPlacingMatching(false);
            setPanelView("matching");
            return;
        }
        if (clue.kind === "thermometer") {
            const state = thermometerEditState(clue);
            setThermometerStart(state.start);
            setThermometerFinish(state.finish);
            setThermometerTarget(state.target);
            setThermometerPlacing(null);
            setThermometerError(null);
            setThermometerPreviewAnswer(clue.answer);
            setPanelView("thermometer");
        }
    }

    const thermoPointIdRef = useRef(0);

    function nextThermometerPointName() {
        return `tp-${thermoPointIdRef.current++}`;
    }

    // Keep new endpoints from claiming the names of legacy exclusions.
    function reserveThermometerPointNames(names: Array<string | undefined>) {
        for (const name of names) {
            const match = THERMO_POINT_NAME_PATTERN.exec(name ?? "");
            if (!match) continue;
            const id = Number(match[1]);
            if (id >= thermoPointIdRef.current) {
                thermoPointIdRef.current = id + 1;
            }
        }
    }

    function handleThermometerPlacement(e: MapMouseEvent) {
        if (!thermometerFirstPoint) {
            const pointA: MapCoordinates = {
                longitude: e.lngLat.lng,
                latitude: e.lngLat.lat,
                name: nextThermometerPointName(),
            };
            setThermometerFirstPoint(pointA);
        } else {
            let pointB: MapCoordinates = {
                longitude: e.lngLat.lng,
                latitude: e.lngLat.lat,
                name: nextThermometerPointName(),
            };

            if (thermometerLength > 0) {
                const from = turf.point([
                    thermometerFirstPoint.longitude,
                    thermometerFirstPoint.latitude,
                ]);
                const to = turf.point([
                    pointB.longitude,
                    pointB.latitude,
                ]);
                const dist = turf.distance(from, to, { units: "miles" });
                if (dist > 0) {
                    const bearing = turf.bearing(from, to);
                    const dest = turf.destination(
                        from,
                        thermometerLength,
                        bearing,
                        { units: "miles" }
                    );
                    pointB = {
                        longitude: dest.geometry.coordinates[0],
                        latitude: dest.geometry.coordinates[1],
                        name: nextThermometerPointName(),
                    };
                }
            }

            setThermometerPairs((prev) => [
                ...prev,
                {
                    id: `thermo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    pointA: { ...thermometerFirstPoint },
                    pointB,
                    length: thermometerLength,
                },
            ]);
            setThermometerFirstPoint(null);
            setThermometerPreview(null);
            setIsPlacingThermometer(false);
        }
    }

    function removeThermometer(id: string) {
        const removed = thermometerPairs.find((pair) => pair.id === id);
        if (!removed) return;

        const remaining = thermometerPairs.filter((pair) => pair.id !== id);

        // Legacy exclusions can belong to more than one saved endpoint.
        const eliminationKeys = (point: MapCoordinates) => [
            point.name || "no name",
            `${point.name}-others`,
        ];
        const keysStillInUse = new Set(
            remaining.flatMap(({ pointA, pointB }) =>
                [pointA, pointB].flatMap(eliminationKeys)
            )
        );
        const keysToRemove = new Set(
            [removed.pointA, removed.pointB]
                .flatMap(eliminationKeys)
                .filter((key) => !keysStillInUse.has(key))
        );

        setThermometerPairs(remaining);
        if (focusedMarker === removed.pointA || focusedMarker === removed.pointB) {
            setFocusedMarker(null);
            setFocusedLayer(null);
            setShowPopup(false);
        }
        setClues((current) => current.filter((clue) => {
            if (clue.kind === "thermometer") {
                return !clue.sourceKey?.startsWith(`thermometer:${id}:`);
            }
            return clue.kind !== "legacy" || !keysToRemove.has(clue.sourceKey ?? "");
        }));
    }

    function handleSupervisorClick(e: MapMouseEvent) {
        if (showPopup || !supDistrictData) return;
        const point = { longitude: e.lngLat.lng, latitude: e.lngLat.lat };
        const district = supDistrictData.features.find(({ geometry, properties }) => {
            return properties?.sup_dist_num != null &&
                (geometry?.type === "Polygon" || geometry?.type === "MultiPolygon") &&
                areaContains(geometry, point);
        });
        if (!district) return;
        setFocusedMarker({ ...point, name: String(district.properties!.sup_dist_num) });
        setFocusedLayer(MapStatus.SUPERVISOR_DISTRICTS);
        setShowPopup(true);
    }

    /**
     * Resolve a map tap on a painted clue outline back to that clue. The hit
     * layer is deliberately wider than the visible stroke, but it is still the
     * real rendered boundary rather than a point-in-region shortcut.
     */
    function clueIdAtMapPoint(e: MapMouseEvent): string | null {
        if (!clueBoundariesVisible) return null;
        const features = e.target.queryRenderedFeatures(e.point, {
            layers: [RECORDED_CLUE_BOUNDARY_HIT_LAYER],
        });
        for (const feature of features) {
            const clueId = feature.properties?.clueId;
            if (typeof clueId === "string" &&
                clues.some((clue) => clue.id === clueId)) {
                return clueId;
            }
        }
        return null;
    }

    function inspectClueFromMap(id: string) {
        setFocusedMarker(null);
        setFocusedLayer(null);
        setShowPopup(false);
        setReplacingKind(null);
        setViewingPendingId(null);
        setInspectedClueId(id);
        setPanelView("clues");
    }

    function handleMapClick(e: MapMouseEvent) {
        const point = { longitude: e.lngLat.lng, latitude: e.lngLat.lat };
        if (isPlacingRadar) {
            // Phones position a fixed crosshair instead of tapping the point.
            if (crosshairMode) return;
            setRadarCenter(point);
            setIsPlacingRadar(false);
            return;
        }
        if (thermometerPlacing) {
            if (crosshairMode) return;
            placeThermometerEndpoint(point);
            return;
        }
        if (isPlacingMatching) {
            // Phones confirm a crosshair so a finger never hides the point.
            if (crosshairMode) return;
            moveMatchingPoint(point);
            return;
        }
        if (
            panelView === "matching" &&
            questionCategory === MapStatus.SUPERVISOR_DISTRICTS &&
            supDistrictData
        ) {
            // Choosing another district is immediate and never opens a popup.
            const candidate = districtCandidate(supDistrictData.features, point);
            if (candidate) {
                selectMatchingDistrict(point);
                return;
            }
        }
        if (isPlacingThermometer) {
            handleThermometerPlacement(e);
            return;
        }
        if (panelView === null || panelView === "clues" || panelView === "layers") {
            const clueId = clueIdAtMapPoint(e);
            if (clueId !== null) {
                inspectClueFromMap(clueId);
                return;
            }
        }
        if (visibleLayers.includes(MapStatus.SUPERVISOR_DISTRICTS)) {
            handleSupervisorClick(e);
        }
    }

    function handleMapMouseMove(e: MapMouseEvent) {
        if (
            isPlacingThermometer &&
            thermometerFirstPoint &&
            thermometerLength > 0
        ) {
            const from = turf.point([
                thermometerFirstPoint.longitude,
                thermometerFirstPoint.latitude,
            ]);
            const to = turf.point([e.lngLat.lng, e.lngLat.lat]);
            const dist = turf.distance(from, to, { units: "miles" });
            if (dist > 0) {
                const bearing = turf.bearing(from, to);
                const dest = turf.destination(
                    from,
                    thermometerLength,
                    bearing,
                    { units: "miles" }
                );
                setThermometerPreview({
                    longitude: dest.geometry.coordinates[0],
                    latitude: dest.geometry.coordinates[1],
                });
            }
        }
    }

    const [settingsAnchorEl, setSettingsAnchorEl] =
        useState<HTMLElement | null>(null);
    const settingsOpen = Boolean(settingsAnchorEl);
    const [archives, setArchives] = useState<GameArchive[]>([]);
    const [viewedArchiveId, setViewedArchiveId] = useState<string | null>(null);
    const [clearDataOpen, setClearDataOpen] = useState(false);

    function dismissAskHint() {
        saveAskHintDismissed(true);
        setAskHintDismissed(true);
    }

    function currentRemainingFraction(): number | null {
        if (remaining !== null) return remaining;
        // A conflicting game still has a final area worth recording: none.
        return conflictCauseId !== null ? 0 : null;
    }

    function applySavedGame(saved: SavedState) {
        // Reserve saved endpoint names, including names kept alive only by
        // retained elimination records (plain and `-others`), so a new point
        // cannot reuse a name that deletion logic treats as an exact key.
        reserveThermometerPointNames([
            ...saved.clues.map((clue) => clue.kind === "legacy" ? clue.sourceKey : undefined),
            ...(saved.thermometerPairs ?? []).flatMap((pair) => [
                pair.pointA.name,
                pair.pointB.name,
            ]),
        ]);
        setClues(saved.clues);
        setThermometerPairs(saved.thermometerPairs ?? []);
        setPendingQuestions(saved.pendingQuestions ?? []);
    }

    function resetTransientQuestionState() {
        setRadarCenter(null);
        setRadarRadius(DEFAULT_RADAR_RADIUS);
        setEditingClueId(null);
        setIsPlacingRadar(false);
        setIsPlacingMatching(false);
        setQuestionCategory(null);
        setMatchingAnchor(null);
        setMatchingChosenKey(null);
        setMatchingPreviewAnswer("keep");
        setIsPlacingThermometer(false);
        setThermometerFirstPoint(null);
        setThermometerPreview(null);
        setThermometerLength(1);
        resetThermometerQuestion();
        setFocusedMarker(null);
        setShowPopup(false);
        setPanelView(null);
        setViewedArchiveId(null);
        setReplacingKind(null);
        setCapturedLocation(null);
        setViewingPendingId(null);
        setAnswerSummary(null);
        setUndoRestoresPending(null);
    }

    function resetGameplay() {
        clearQuestionDraft();
        clearActiveWalk();
        setDraft(null);
        setActiveWalk(null);
        setClues([]);
        setThermometerPairs([]);
        setPendingQuestions([]);
        resetTransientQuestionState();
    }

    function startNewGame() {
        const archive = archiveGame(gameState, currentRemainingFraction());
        if (archive) {
            const next = appendArchive(archives, archive);
            saveArchives(next);
            setArchives(next);
        }
        // Drop any fields only known to later tickets along with this game.
        clearSavedGameRecord();
        saveState({ clues: [], thermometerPairs: [], pendingQuestions: [] });
        resetGameplay();
        setSettingsAnchorEl(null);
    }

    function restoreArchive(archive: GameArchive) {
        const displaced = archiveGame(gameState, currentRemainingFraction());
        const remainingArchives = deleteArchive(archives, archive.id);
        const next = displaced ? appendArchive(remainingArchives, displaced) : remainingArchives;
        if (!restoreGameSnapshot(archive)) return;
        const restored = loadSavedState();
        if (!restored) return;
        saveArchives(next);
        setArchives(next);
        applySavedGame(restored);
        resetTransientQuestionState();
        setDraft(loadQuestionDraft());
        setActiveWalk(loadActiveWalk());
        setSettingsAnchorEl(null);
        setViewedArchiveId(null);
    }

    function removeArchive(id: string) {
        const next = deleteArchive(archives, id);
        saveArchives(next);
        setArchives(next);
        setViewedArchiveId((current) => current === id ? null : current);
    }

    function confirmClearLocalData() {
        suspendLocalSaves();
        clearLocalData();
        setClearDataOpen(false);
        window.location.reload();
    }

    function archiveClues(archive: GameArchive): { id: string; label: string; answer: string }[] {
        const stored = (archive.game as { clues?: unknown }).clues;
        if (!Array.isArray(stored)) return [];
        return stored.flatMap((clue) => {
            const entry = clue as { id?: unknown; label?: unknown; answer?: unknown };
            return typeof entry.id === "string" && typeof entry.label === "string"
                ? [{
                    id: entry.id,
                    label: entry.label,
                    answer: entry.answer === "keep" ? "Yes" : "No",
                }]
                : [];
        });
    }

    function closePanel() {
        // Closing a new question keeps its draft. Only leaving an edit resets
        // the borrowed form fields.
        if (editingClueId !== null) {
            resetClueEditFields();
            setInspectedClueId(null);
            setViewingPendingId(null);
            setPanelView(null);
            return;
        }
        if (panelView === "radar") setIsPlacingRadar(false);
        if (panelView === "thermometer") setThermometerPlacing(null);
        if (panelView === "matching") {
            setIsPlacingMatching(false);
            // Closing exits the question, so its temporary layer and proposal
            // disappear; the saved draft restores them on resume.
            setMatchingChosenKey(null);
        }
        setReplacingKind(null);
        setInspectedClueId(null);
        setViewingPendingId(null);
        // Closing exits the question, so a temporary question layer is dismissed.
        setQuestionCategory(null);
        setPanelView(null);
    }

    function openNav(view: "clues" | "ask" | "layers") {
        if (panelView === view) {
            closePanel();
            return;
        }
        // Navigation never discards the question being configured. Only Ask
        // leaves the question itself and restores the chosen layers. Leaving an
        // editor abandons the correction, never the saved draft.
        if (editingClueId !== null) resetClueEditFields();
        if (panelView === "radar") setIsPlacingRadar(false);
        if (panelView === "thermometer") setThermometerPlacing(null);
        if (panelView === "matching") setIsPlacingMatching(false);
        setReplacingKind(null);
        if (view !== "clues") setInspectedClueId(null);
        setViewingPendingId(null);
        if (view === "ask") setQuestionCategory(null);
        setPanelView(view);
    }

    /**
     * Open the clue log on the answer that emptied the area. The recorded
     * answers stay in place so the seeker can inspect, correct or undo one
     * without losing the rest of the game.
     */
    function reviewConflict() {
        if (panelView === "radar") setIsPlacingRadar(false);
        setReplacingKind(null);
        setPanelView("clues");
        setInspectedClueId(conflictCauseId);
    }

    function openQuestion(kind: QuestionKind, resumeSavedDraft: boolean) {
        setReplacingKind(null);
        setEditingClueId(null);
        setQuestionCategory(null);
        setIsPlacingMatching(false);
        setMatchingChosenKey(null);
        if (kind === "radar") {
            const saved =
                resumeSavedDraft && draft?.kind === "radar" ? draft : null;
            setRadarCenter(saved?.center ?? null);
            setRadarRadius(saved?.radius ?? DEFAULT_RADAR_RADIUS);
            setRadarPreviewAnswer("keep");
            setIsPlacingRadar(false);
            setCapturedLocation(null);
            setQuestionSession((session) => session + 1);
        }
        if (kind === "thermometer") {
            const saved =
                resumeSavedDraft && draft?.kind === "thermometer" ? draft : null;
            setThermometerStart(saved?.start ?? null);
            setThermometerFinish(saved?.finish ?? null);
            setThermometerTarget(saved?.target ?? DEFAULT_THERMOMETER_TARGET);
            setThermometerPlacing(null);
            setThermometerError(null);
            setThermometerPreviewAnswer("keep");
            setQuestionSession((session) => session + 1);
        }
        if (kind === "matching") {
            const saved =
                resumeSavedDraft && draft?.kind === "matching" ? draft : null;
            setQuestionCategory(
                saved?.category !== null &&
                saved?.category !== undefined &&
                isLandmarkLayer(saved.category)
                    ? saved.category
                    : null
            );
            setMatchingAnchor(saved?.anchor ?? null);
            setMatchingChosenKey(saved?.selection?.sourceKey ?? null);
            setMatchingPreviewAnswer("keep");
            setQuestionSession((session) => session + 1);
        }
        setPanelView(kind);
    }

    function pickQuestion(kind: QuestionKind) {
        // A live walk is not a draft: resuming it must leave a different
        // question's draft untouched and skip the replace prompt.
        if (kind === "thermometer" && activeWalk) {
            openQuestion(kind, false);
            return;
        }
        // A saved draft is never replaced without an explicit choice.
        if (draft) {
            setReplacingKind(kind);
            return;
        }
        openQuestion(kind, false);
    }

    function resumeDraft() {
        if (!draft) return;
        openQuestion(draft.kind, true);
    }

    function discardAndStart() {
        const kind = replacingKind ?? "radar";
        discardDraft(false);
        openQuestion(kind, false);
    }

    function confirmCrosshair() {
        // Stop drag inertia before reading the center so the reveal pan that
        // keeps the pin above the sheet is not overwritten by a late move.
        mapRef.current?.stop();
        const point = readMapCenter(mapRef.current);
        if (!point) return;
        setRadarCenter(point);
        setIsPlacingRadar(false);
    }

    function confirmMatchingCrosshair() {
        mapRef.current?.stop();
        const point = readMapCenter(mapRef.current);
        if (!point) return;
        moveMatchingPoint(point);
    }

    function backToAsk() {
        setQuestionCategory(null);
        setThermometerPlacing(null);
        setIsPlacingMatching(false);
        setPanelView("ask");
    }

    function toggleThermometerPlacement() {
        setIsPlacingRadar(false);
        setThermometerPlacing(null);
        setIsPlacingMatching(false);
        setIsPlacingThermometer(!isPlacingThermometer);
    }

    const draftSummary: DraftSummary | null = draft?.kind === "radar"
        ? {
            kind: "radar",
            label: "Radar",
            detail: draft.center
                ? `Center pinned · ${draft.radius} mi`
                : `Radius ${draft.radius} mi`,
        }
        : draft?.kind === "thermometer"
            ? {
                kind: "thermometer",
                label: "Thermometer",
                detail: [
                    `${draft.target} mi target`,
                    draft.start ? "start pinned" : "start pending",
                    draft.finish ? "finish pinned" : "finish pending",
                ].join(" · "),
            }
            : draft?.kind === "matching"
            ? {
                kind: "matching" as const,
                label: "Matching",
                detail: [
                    draft.category === null
                        ? "No category selected"
                        : LANDMARK_LAYERS.find(({ value }) => value === draft.category)?.label ??
                          "Category selected",
                    draft.selection?.label,
                ].filter(Boolean).join(" · "),
            }
            : null;
    const clueBoundaryCells = layerGroups.flatMap(({ layer, cells }) =>
        cells.flatMap((cell, index) => cell === null
            ? []
            : [{ key: `clue-${layer}-${index}`, cell }])
    );
    const hasClueBoundaries = clueBoundaryCells.length > 0 ||
        thermometerCells.some((cells) => cells.some((cell) => cell !== null)) ||
        (recordedClueBoundaries?.features.length ?? 0) > 0;
    const viewedPending = viewingPendingId === null
        ? null
        : pendingQuestions.find((question) => question.id === viewingPendingId) ?? null;
    const panelMeta = panelView === null
        ? null
        : panelView === "clues"
            ? {
                kicker: pendingQuestions.length > 0
                    ? `${pendingQuestions.length} awaiting · ${clues.length} ${clues.length === 1 ? "clue" : "clues"}`
                    : `${clues.length} ${clues.length === 1 ? "clue" : "clues"}`,
                title: "Clue log",
            }
            : panelView === "pending"
                ? {
                    kicker: "Awaiting answer",
                    title: viewedPending
                        ? pendingQuestionTitle(viewedPending.question)
                        : "Question",
                }
                : panelView === "matching"
                    ? {
                        kicker: "Ask · Matching",
                        title: matchingIsDistrict ? "District" : "Landmark",
                    }
                    : PANEL_TITLES[panelView];
    const highlightedArea = (() => {
        if (!highlightMyPolygon || !currentLocation) return null;
        if (visibleLayers.includes(MapStatus.SUPERVISOR_DISTRICTS)) {
            const district = supDistrictData?.features.find(({ geometry }) =>
                (geometry?.type === "Polygon" || geometry?.type === "MultiPolygon") &&
                areaContains(geometry, currentLocation)
            )?.geometry;
            if (district) return district;
        }
        for (const { cells } of layerGroups) {
            const area = cells
                .filter((cell): cell is CluePoint[] => cell !== null)
                .map(polygonArea)
                .find((candidate) => candidate && areaContains(candidate, currentLocation));
            if (area) return area;
        }
        return null;
    })();

    function fitRemainingArea() {
        const bounds = searchArea && areaBounds(searchArea);
        if (!bounds) return;
        // A fixed padding keeps disconnected regions fully visible; an empty
        // result has no bounds and is never fitted.
        mapRef.current?.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 0 });
    }

    return (
        <div className={styles.app}>
            <div
                className={isPlacingRadar || isPlacingMatching ? `${styles.mapWrapper} ${styles.placingRadar}` : styles.mapWrapper}
                data-landmark-layers={visibleLayers.join(" ")}
                data-clue-boundaries={clueBoundariesVisible && hasClueBoundaries ? "on" : "off"}
                data-thermometer-divider={panelView === "thermometer" && thermometerSideAreas ? "on" : "off"}
                data-active-walk={activeWalk ? "on" : "off"}
                data-inspected-clue={inspectedClueId ?? undefined}
            >
                <Map
                    {...viewState}
                    ref={mapRef}
                    onMove={(evt: ViewStateChangeEvent) =>
                        setViewState(evt.viewState)
                    }
                    mapboxAccessToken={MAPBOX_TOKEN}
                    style={{ width: "100%", height: "100%" }}
                    mapStyle={isDarkMode ? mapboxDarkStyle : mapboxLightStyle}
                    onClick={handleMapClick}
                    onMouseMove={handleMapMouseMove}
                    maxPitch={0}
                >
                    {overlayVisible && hasActiveClues && eliminatedArea && (
                        <Source
                            id="eliminated-area"
                            type="geojson"
                            data={{ type: "Feature", geometry: eliminatedArea, properties: {} }}
                        >
                            <Layer
                                type="fill"
                                paint={{
                                    "fill-color": ELIMINATED_AREA_COLOR,
                                    "fill-opacity": REMOVED_AREA_OPACITY,
                                }}
                            />
                        </Source>
                    )}
                    {overlayVisible && hasActiveClues && searchArea && (
                        <Source
                            id="remaining-search-area"
                            type="geojson"
                            data={{ type: "Feature", geometry: searchArea, properties: {} }}
                        >
                            <Layer type="line" paint={{ "line-color": REMAINING_AREA_COLOR, "line-width": 3 }} />
                        </Source>
                    )}
                    {highlightedArea && (
                        <Source
                            id="current-location-area"
                            type="geojson"
                            data={{ type: "Feature", geometry: highlightedArea, properties: {} }}
                        >
                            <Layer type="fill" paint={{ "fill-color": theme.palette.primary.main, "fill-opacity": 0.2 }} />
                        </Source>
                    )}
                    {radarPreview && (
                        <Source
                            id="radar-preview"
                            type="geojson"
                            data={{ type: "Feature", geometry: radarPreview, properties: {} }}
                        >
                            <Layer type="line" paint={{ "line-color": RADAR_COLOR, "line-width": 2, "line-dasharray": [2, 2] }} />
                        </Source>
                    )}
                    {radarOutcomeArea && (
                        <Source
                            id="radar-outcome-preview"
                            type="geojson"
                            data={{ type: "Feature", geometry: radarOutcomeArea, properties: {} }}
                        >
                            <Layer type="fill" paint={{ "fill-color": OUTCOME_COLOR, "fill-opacity": 0.24 }} />
                            <Layer type="line" paint={{ "line-color": OUTCOME_COLOR, "line-width": 2 }} />
                        </Source>
                    )}
                    {panelView === "matching" && matchingSelection && (
                        <Source
                            id="matching-region"
                            type="geojson"
                            data={{ type: "Feature", geometry: matchingSelection.area, properties: {} }}
                        >
                            <Layer type="fill" paint={{ "fill-color": MATCHING_COLOR, "fill-opacity": 0.12 }} />
                            <Layer type="line" paint={{ "line-color": MATCHING_COLOR, "line-width": 2.5 }} />
                        </Source>
                    )}
                    {matchingOutcomeArea && (
                        <Source
                            id="matching-outcome-preview"
                            type="geojson"
                            data={{ type: "Feature", geometry: matchingOutcomeArea, properties: {} }}
                        >
                            <Layer type="fill" paint={{ "fill-color": OUTCOME_COLOR, "fill-opacity": 0.28 }} />
                            <Layer type="line" paint={{ "line-color": OUTCOME_COLOR, "line-width": 2 }} />
                        </Source>
                    )}
                    {inspectedClueArea && (
                        <Source
                            id="inspected-clue-area"
                            type="geojson"
                            data={{ type: "Feature", geometry: inspectedClueArea, properties: {} }}
                        >
                            <Layer type="fill" paint={{ "fill-color": INSPECTED_CLUE_COLOR, "fill-opacity": 0.14 }} />
                            <Layer type="line" paint={{ "line-color": INSPECTED_CLUE_COLOR, "line-width": 3 }} />
                        </Source>
                    )}
                    {clueBoundariesVisible &&
                        recordedClueBoundaries &&
                        recordedClueBoundaries.features.length > 0 && (
                        <Source
                            id="recorded-clue-boundaries"
                            type="geojson"
                            data={recordedClueBoundaries}
                        >
                            <Layer
                                id={RECORDED_CLUE_BOUNDARY_HIT_LAYER}
                                type="line"
                                paint={{
                                    "line-color": "#0b0f12",
                                    "line-width": 18,
                                    "line-opacity": 0.01,
                                }}
                            />
                            <Layer
                                id="recorded-clue-boundary"
                                type="line"
                                filter={["==", ["get", "enabled"], true]}
                                paint={{
                                    "line-color": CLUE_BOUNDARY_COLOR,
                                    "line-width": 2.5,
                                }}
                            />
                            <Layer
                                id="recorded-clue-boundary-disabled"
                                type="line"
                                filter={["==", ["get", "enabled"], false]}
                                paint={{
                                    "line-color": "#7d7d7d",
                                    "line-width": 1.5,
                                    "line-dasharray": [2, 2],
                                }}
                            />
                        </Source>
                    )}
                    {radarCenter && (
                        <Marker longitude={radarCenter.longitude} latitude={radarCenter.latitude} anchor="center">
                            <div ref={radarCenterPinRef} className={styles.radarPin} style={{ backgroundColor: RADAR_COLOR }} data-testid="radar-center-pin" />
                        </Marker>
                    )}
                    {clues.map((clue) => clue.kind === "radar" && clue.enabled && clue.id !== editingRadarId && (
                        <Marker key={clue.id} longitude={clue.center.longitude} latitude={clue.center.latitude} anchor="center">
                            <div className={`${styles.radarPin} ${styles.savedRadarPin}`} style={{ backgroundColor: RADAR_COLOR }} />
                        </Marker>
                    ))}
                    {thermometerSideAreas && panelView === "thermometer" && (
                        <Line
                            coords={thermometerSideAreas.divider}
                            color={RADAR_COLOR}
                            width={2}
                        />
                    )}
                    {activeWalk?.finish && (
                        <Line
                            coords={[activeWalk.start, activeWalk.finish]}
                            color={THERMOMETER_START_COLOR}
                            width={2}
                        />
                    )}
                    {thermometerOutcomeArea && (
                        <Source
                            id="thermometer-outcome-preview"
                            type="geojson"
                            data={{ type: "Feature", geometry: thermometerOutcomeArea, properties: {} }}
                        >
                            <Layer type="fill" paint={{ "fill-color": OUTCOME_COLOR, "fill-opacity": 0.24 }} />
                            <Layer type="line" paint={{ "line-color": OUTCOME_COLOR, "line-width": 2 }} />
                        </Source>
                    )}
                    {thermometerStartPoint && (
                        <Marker
                            longitude={thermometerStartPoint.longitude}
                            latitude={thermometerStartPoint.latitude}
                            anchor="center"
                        >
                            <div
                                data-testid="thermometer-start-pin"
                                style={{
                                    width: "16px",
                                    height: "16px",
                                    borderRadius: "50%",
                                    background: THERMOMETER_START_COLOR,
                                    border: "3px solid #fff",
                                    boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.45)",
                                    pointerEvents: "none",
                                }}
                            />
                        </Marker>
                    )}
                    {thermometerFinishPoint && (
                        <Marker
                            longitude={thermometerFinishPoint.longitude}
                            latitude={thermometerFinishPoint.latitude}
                            anchor="center"
                        >
                            <div
                                data-testid="thermometer-finish-pin"
                                style={{
                                    width: "16px",
                                    height: "16px",
                                    borderRadius: "50%",
                                    background: THERMOMETER_FINISH_COLOR,
                                    border: "3px solid #fff",
                                    boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.45)",
                                    pointerEvents: "none",
                                }}
                            />
                        </Marker>
                    )}
                    <GeolocateControl
                        trackUserLocation={true}
                        positionOptions={{
                            enableHighAccuracy: true,
                        }}
                        onGeolocate={(e: any) => {
                            const { longitude, latitude } = e.coords;
                            setCurrentLocation({ longitude, latitude });
                        }}
                        ref={geoControlRef}
                    />
                    <NavigationControl position="bottom-right" />
                    {layerGroups.flatMap(({ layer, points }) => points.map((coord) => (
                        <Marker
                            key={`${layer}-${coord.longitude}-${coord.latitude}`}
                            longitude={coord.longitude}
                            latitude={coord.latitude}
                            anchor="center"
                            onClick={(e) => {
                                e.originalEvent.stopPropagation();
                                if (isPlacingRadar) {
                                    if (crosshairMode) return;
                                    setRadarCenter(coord);
                                    setIsPlacingRadar(false);
                                    return;
                                }
                                if (
                                    panelView === "matching" &&
                                    questionCategory === layer
                                ) {
                                    // Tapping a marker overrides the proposed
                                    // landmark without leaving the question.
                                    setMatchingChosenKey(
                                        landmarkSourceKey(layer, coord)
                                    );
                                    setIsPlacingMatching(false);
                                    return;
                                }
                                setFocusedMarker(coord);
                                setFocusedLayer(layer);
                                setShowPopup(true);
                            }}
                        >
                            <div
                                data-landmark-layer={layer}
                                data-landmark-name={coord.name ?? ""}
                                style={{
                                    ...landmarkMarkerStyle(layer),
                                    width: "18px",
                                    height: "18px",
                                    border: "2px solid #fff",
                                    boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.45)",
                                }}
                            />
                        </Marker>
                    )))}
                    {isPlacingThermometer && (
                        <div
                            style={{
                                position: "absolute",
                                top: "10px",
                                left: "50%",
                                transform: "translateX(-50%)",
                                background: "rgba(0,0,0,0.7)",
                                color: "#fff",
                                padding: "6px 14px",
                                borderRadius: "6px",
                                zIndex: 10,
                                fontSize: "14px",
                                fontWeight: 600,
                                pointerEvents: "none",
                            }}
                        >
                            {thermometerFirstPoint
                                ? "Click to place second point"
                                : "Click to place first point"}
                        </div>
                    )}
                    {thermometerFirstPoint && (
                        <Marker
                            longitude={thermometerFirstPoint.longitude}
                            latitude={thermometerFirstPoint.latitude}
                            anchor="center"
                        >
                            <div
                                style={{
                                    background: "#ffaa00",
                                    width: "18px",
                                    height: "18px",
                                    borderRadius: "50%",
                                    border: "3px solid #fff",
                                }}
                            />
                        </Marker>
                    )}
                    {thermometerPreview && (
                        <Marker
                            longitude={thermometerPreview.longitude}
                            latitude={thermometerPreview.latitude}
                            anchor="center"
                        >
                            <div
                                style={{
                                    background: "rgba(255, 68, 255, 0.4)",
                                    width: "16px",
                                    height: "16px",
                                    borderRadius: "50%",
                                    border: "2px dashed rgba(255, 68, 255, 0.6)",
                                }}
                            />
                        </Marker>
                    )}
                    {thermometerPairs
                        .flatMap((pair) => [pair.pointA, pair.pointB])
                        .map((point, idx) => (
                            <Marker
                                key={`thermo-${idx}`}
                                longitude={point.longitude}
                                latitude={point.latitude}
                                anchor="center"
                                onClick={(e) => {
                                    e.originalEvent.stopPropagation();
                                    if (isPlacingRadar) {
                                        if (crosshairMode) return;
                                        setRadarCenter(point);
                                        setIsPlacingRadar(false);
                                        return;
                                    }
                                    setFocusedMarker(point);
                                    setFocusedLayer(null);
                                    setShowPopup(true);
                                }}
                            >
                                <div
                                    style={{
                                        background: "#ff44ff",
                                        width: "16px",
                                        height: "16px",
                                        borderRadius: "50%",
                                        border: "2px solid #fff",
                                        cursor: "pointer",
                                    }}
                                />
                            </Marker>
                        ))}
                    {clueBoundariesVisible && clueBoundaryCells.map(({ key, cell }) => (
                        <Line
                            key={key}
                            coords={cell}
                            color={CLUE_BOUNDARY_COLOR}
                            width={2}
                        />
                    ))}
                    {clueBoundariesVisible && thermometerCells.flat().filter((cell) => cell !== null).map((cell, i) => (
                        <Line
                            key={`thermo-cell-${i}`}
                            coords={cell}
                            color={"#ff44ff"}
                            width={3}
                        />
                    ))}
                    {focusedMarker && focusedTarget && showPopup && (
                        <Popup
                            longitude={focusedMarker.longitude}
                            latitude={focusedMarker.latitude}
                            onClose={() => {
                                setFocusedMarker(null);
                                setFocusedLayer(null);
                                setShowPopup(false);
                            }}
                            closeButton={false}
                        >
                            <div
                                className={styles.popup}
                                style={{
                                    background:
                                        theme.palette.background.default,
                                }}
                            >
                                {focusedTarget.label}
                                <Button
                                    onClick={() => toggleRegionClue("exclude")}
                                    variant="outlined"
                                >
                                    {clues.some((clue) => clue.enabled && matchesRegionAnswer(clue, focusedTarget, "exclude"))
                                        ? "Undo"
                                        : "Eliminate"}
                                </Button>
                                <Button
                                    onClick={() => toggleRegionClue("keep")}
                                    variant="outlined"
                                >
                                    {clues.some((clue) => clue.enabled && matchesRegionAnswer(clue, focusedTarget, "keep"))
                                        ? "Undo"
                                        : "Eliminate Others"}
                                </Button>
                            </div>
                        </Popup>
                    )}
                    {visibleLayers.includes(MapStatus.SUPERVISOR_DISTRICTS) &&
                        supDistrictData && (
                            <Source
                                key={"district-data"}
                                type="geojson"
                                data={supDistrictData}
                            >
                                <Layer
                                    type="line"
                                    paint={{
                                        "line-color":
                                            theme.palette.getContrastText(
                                                theme.palette.background.default
                                            ),
                                        "line-width": 2,
                                    }}
                                />
                            </Source>
                        )}
                    <div
                        style={{
                            position: "absolute",
                            top: 50,
                            right: 7,
                            zIndex: 10,
                        }}
                    >
                        <IconButton
                            aria-label="Map settings"
                            onClick={(e) =>
                                setSettingsAnchorEl(
                                    settingsOpen ? null : e.currentTarget
                                )
                            }
                            size="small"
                            sx={{
                                bgcolor: "rgba(0,0,0,0.6)",
                                color: "#fff",
                                "&:hover": {
                                    bgcolor: "rgba(0,0,0,0.8)",
                                },
                            }}
                        >
                            <Settings />
                        </IconButton>
                    </div>
                </Map>
                {isPlacingRadar && crosshairMode && <MapCrosshair />}
                {thermometerPlacing && crosshairMode && (
                    <MapCrosshair testId="thermometer-crosshair" />
                )}
                {isPlacingMatching && crosshairMode && <MapCrosshair />}
                <SeekerNav
                    clueCount={clues.length}
                    pendingCount={pendingQuestions.length}
                    askActive={panelView === "ask" ||
                        (panelView !== null && QUESTION_VIEWS.has(panelView))}
                    activeView={panelView}
                    hintVisible={!askHintDismissed && panelView === null}
                    onDismissHint={dismissAskHint}
                    onOpen={openNav}
                />
                <RemainingAreaBadge
                    fraction={remaining}
                    conflict={conflictCauseId !== null}
                    canFit={searchArea !== null && remaining !== null}
                    onFit={fitRemainingArea}
                    onReview={reviewConflict}
                />
                {answerSummary && (
                    <AnswerSummary
                        record={answerSummary}
                        onUndo={undoAnswer}
                        onReview={answerSummary.conflict ? reviewConflict : undefined}
                    />
                )}
                {panelView && panelMeta && (
                    <SeekerPanel
                        key={panelView}
                        panelRef={cluePanelRef}
                        view={panelView}
                        kicker={panelMeta.kicker}
                        title={panelMeta.title}
                        onBack={QUESTION_VIEWS.has(panelView)
                            ? backToAsk
                            : undefined}
                        onClose={closePanel}
                    >
                        {panelView === "ask" && (
                            <AskPanel
                                onPick={pickQuestion}
                                draft={draftSummary}
                                replacingKind={replacingKind}
                                onResumeDraft={resumeDraft}
                                onDiscardDraft={() => discardDraft(false)}
                                onDiscardAndStart={discardAndStart}
                            />
                        )}
                        {(panelView === "radar" || panelView === "clues") && (
                            <CluePanel
                                view={panelView}
                                clues={clues}
                                history={clueHistory?.newestFirst ?? []}
                                inspectedClueId={inspectedClueId}
                                onInspectClue={setInspectedClueId}
                                pending={pendingQuestions}
                                onOpenPending={openPending}
                                onDiscardPending={discardPending}
                                conflictClueId={conflictCauseId}
                                conflictingClueIds={conflictingClueIds}
                                onUndoLastAnswer={answerSummary ? undoAnswer : undefined}
                                radarCenter={radarCenter}
                                radarRadius={radarRadius}
                                onRadarRadiusChange={setRadarRadius}
                                canUseLocation={capturedLocation !== null}
                                onUseLocation={() => {
                                    if (capturedLocation) setRadarCenter({ ...capturedLocation });
                                    setRadarPlacement(false);
                                }}
                                onRadarPlacementChange={setRadarPlacement}
                                onClose={closePanel}
                                onSaveRadar={saveRadar}
                                onSetAsideRadar={setAsideRadar}
                                onDiscardDraft={() => discardDraft(true)}
                                onCancelEdit={cancelClueEdit}
                                editedRadar={editedRadar}
                                onEditClue={editClue}
                                onUpdateClue={(updated) => setClues((current) =>
                                    current.map((clue) => clue.id === updated.id ? updated : clue)
                                )}
                                onRemoveClue={(id) => setClues((current) =>
                                    current.filter((clue) => clue.id !== id)
                                )}
                                isPlacingRadar={isPlacingRadar}
                                locationStatus={locationStatus}
                                crosshairMode={crosshairMode}
                                onConfirmCrosshair={confirmCrosshair}
                                preview={radarOutcomes}
                                previewAnswer={radarPreviewAnswer}
                                onPreviewAnswerChange={setRadarPreviewAnswer}
                            />
                        )}
                        {panelView === "matching" && (
                            <MatchingPanel
                                category={questionCategory}
                                onCategoryChange={chooseMatchingCategory}
                                selection={matchingSelection}
                                anchor={matchingAnchor}
                                isOverridden={matchingIsOverridden}
                                onUseNearest={() => setMatchingChosenKey(null)}
                                locationStatus={matchingLocationStatus}
                                isPlacing={isPlacingMatching}
                                onPlacementChange={setMatchingPlacement}
                                crosshairMode={crosshairMode}
                                onConfirmCrosshair={confirmMatchingCrosshair}
                                preview={matchingOutcomes}
                                previewAnswer={matchingPreviewAnswer}
                                onPreviewAnswerChange={setMatchingPreviewAnswer}
                                onSave={saveMatching}
                                onDiscardDraft={() => discardDraft(true)}
                                editing={editingClue?.kind === "matching"}
                                canSaveEdits={
                                    matchingSelection !== null &&
                                    matchingOutcomes !== null &&
                                    !isPlacingMatching
                                }
                                onSaveEdits={saveMatchingEdits}
                                onCancelEdit={cancelClueEdit}
                            />
                        )}
                        {panelView === "thermometer" && (
                            <ThermometerPanel
                                start={thermometerStartPoint}
                                finish={thermometerFinishPoint}
                                target={thermometerTargetValue}
                                onTargetChange={(value) => {
                                    if (editingClue?.kind === "thermometer") {
                                        setThermometerTarget(value);
                                    } else if (activeWalk) {
                                        const next = { ...activeWalk, target: value };
                                        saveActiveWalk(next);
                                        setActiveWalk(next);
                                    } else {
                                        setThermometerTarget(value);
                                    }
                                }}
                                placing={thermometerPlacing}
                                onPlace={setThermometerEndpointPlacement}
                                onConfirmCrosshair={confirmThermometerCrosshair}
                                crosshairMode={crosshairMode}
                                locationStatus={thermometerLocationStatus}
                                distanceMiles={thermometerMiles}
                                targetMiles={thermometerTargetMiles}
                                error={thermometerPanelError}
                                preview={thermometerOutcomes}
                                previewAnswer={thermometerPreviewAnswer}
                                onPreviewAnswerChange={setThermometerPreviewAnswer}
                                liveWalk={activeWalk !== null && editingClueId === null}
                                walkConfirmed={activeWalk?.finishConfirmed ?? false}
                                walkProgressMiles={liveWalkProgress}
                                walkProgressFraction={liveWalkFraction}
                                walkReachedTarget={liveWalkReachedTarget}
                                walkLocationStatus={walkLocationStatus}
                                canStartWalk={canStartWalk}
                                onStartWalk={startThermometerWalk}
                                canConfirmFinish={canConfirmWalkFinish}
                                onConfirmFinish={confirmThermometerFinish}
                                onAdjustFinish={adjustThermometerFinish}
                                onCancelWalk={cancelThermometerWalk}
                                canAnswer={canAnswerThermometer}
                                onAnswer={saveThermometer}
                                onSetAside={setAsideThermometer}
                                onDiscard={discardThermometerDraft}
                                editing={editingClue?.kind === "thermometer"}
                                canSaveEdits={
                                    thermometer !== null &&
                                    !thermometerCoincident &&
                                    thermometerPlacing === null &&
                                    thermometerPanelError === null
                                }
                                onSaveEdits={saveThermometerEdits}
                                onCancelEdit={cancelClueEdit}
                            />
                        )}
                        {panelView === "pending" && viewedPending && (
                            <PendingQuestionPanel
                                pending={viewedPending}
                                onAnswer={(answer) => answerPending(viewedPending.id, answer)}
                                onDiscard={() => discardPending(viewedPending.id)}
                                onClose={closePanel}
                            />
                        )}
                        {panelView === "layers" && (
                            <LayersPanel
                                overlayVisible={overlayVisible}
                                onOverlayVisibleChange={setOverlayVisible}
                                clueBoundariesVisible={clueBoundariesVisible}
                                onClueBoundariesVisibleChange={setClueBoundariesVisible}
                                landmarkLayers={landmarkLayers}
                                onToggleLandmarkLayer={(layer) => setLandmarkLayers(
                                    (current) => toggleLandmarkLayer(current, layer)
                                )}
                                onClearLandmarkLayers={() => setLandmarkLayers([])}
                            />
                        )}
                    </SeekerPanel>
                )}
                <Popover
                    open={settingsOpen}
                    anchorEl={settingsAnchorEl}
                    onClose={() => setSettingsAnchorEl(null)}
                    anchorOrigin={{
                        vertical: "bottom",
                        horizontal: "right",
                    }}
                    transformOrigin={{
                        vertical: "top",
                        horizontal: "right",
                    }}
                    slotProps={{
                        paper: {
                            sx: { p: 2, minWidth: 280, maxHeight: "80vh", overflowY: "auto" },
                        },
                    }}
                >
                    <div className={styles.settingsContent} data-testid="settings-panel">
                        <div className={styles.settingsGroup} data-testid="settings-appearance">
                            <span className={styles.sectionLabel}>
                                Appearance
                            </span>
                            <FormControlLabel
                                control={
                                    <Switch
                                        size="small"
                                        checked={isDarkMode}
                                        onChange={toggleDarkMode}
                                    />
                                }
                                label="Dark Mode"
                                labelPlacement="end"
                                className={styles.switchLabel}
                            />

                            <FormControl size="small" fullWidth>
                                <InputLabel>Map</InputLabel>
                                <Select
                                    value={landmarkLayers[0] ?? MapStatus.NONE}
                                    label="Map"
                                    onChange={(event) => {
                                        const value = event.target.value as MapStatusType;
                                        setLandmarkLayers(value === MapStatus.NONE
                                            ? []
                                            : [value as LandmarkLayer]);
                                    }}
                                >
                                    <MenuItem value={MapStatus.NONE}>
                                        None
                                    </MenuItem>
                                    <MenuItem value={MapStatus.AQUARIUM}>
                                        Aquariums
                                    </MenuItem>
                                    <MenuItem value={MapStatus.THEATERS}>
                                        Theaters
                                    </MenuItem>
                                    <MenuItem value={MapStatus.MOUNTAINS}>
                                        Mountains
                                    </MenuItem>
                                    <MenuItem value={MapStatus.GOLF_COURSES}>
                                        Golf
                                    </MenuItem>
                                    <MenuItem value={MapStatus.SUPERVISOR_DISTRICTS}>
                                        Districts
                                    </MenuItem>
                                    <MenuItem value={MapStatus.HOSPITALS}>
                                        Hospitals
                                    </MenuItem>
                                    <MenuItem value={MapStatus.DOG_PARKS}>
                                        Dog Parks
                                    </MenuItem>
                                    <MenuItem value={MapStatus.LIBRARIES}>
                                        Libraries
                                    </MenuItem>
                                    <MenuItem value={MapStatus.FARMERS_MARKETS}>
                                        Farmers Mkt
                                    </MenuItem>
                                    <MenuItem value={MapStatus.FOREIGN_CONSULATES}>
                                        Consulates
                                    </MenuItem>
                                </Select>
                            </FormControl>

                            <FormControlLabel
                                control={
                                    <Switch
                                        size="small"
                                        checked={highlightMyPolygon}
                                        onChange={(e) =>
                                            setHighlightMyPolygon(
                                                e.target.checked
                                            )
                                        }
                                    />
                                }
                                label="Highlight"
                                labelPlacement="end"
                                className={styles.switchLabel}
                            />
                        </div>

                        <Divider />

                        <div className={styles.settingsGroup} data-testid="settings-game">
                            <span className={styles.sectionLabel}>
                                Game
                            </span>
                            <Button
                                size="small"
                                variant="outlined"
                                data-testid="settings-new-game"
                                onClick={startNewGame}
                            >
                                Start new game
                            </Button>
                            <span className={styles.archiveHeading}>
                                Past games
                            </span>
                            {archives.length === 0 && (
                                <span className={styles.archiveEmpty} data-testid="archive-empty">
                                    No past games yet
                                </span>
                            )}
                            {archives.map((archive) => {
                                const archivedClues = archiveClues(archive);
                                return (
                                    <div
                                        key={archive.id}
                                        className={styles.archiveRow}
                                        data-testid="archive-row"
                                        data-archive-id={archive.id}
                                        data-clue-count={archive.clueCount}
                                        data-remaining={formatArchiveRemaining(
                                            archive.remainingFraction
                                        )}
                                        data-started-at={formatArchiveDate(
                                            archive.startedAt
                                        )}
                                    >
                                        <button
                                            type="button"
                                            className={styles.archiveSummary}
                                            data-testid="archive-view"
                                            aria-expanded={viewedArchiveId === archive.id}
                                            onClick={() =>
                                                setViewedArchiveId((current) =>
                                                    current === archive.id ? null : archive.id
                                                )
                                            }
                                        >
                                            <span className={styles.archiveDate}>
                                                {formatArchiveDate(archive.startedAt)}
                                            </span>
                                            <span className={styles.archiveMeta}>
                                                {archive.clueCount}{" "}
                                                {archive.clueCount === 1 ? "clue" : "clues"} ·{" "}
                                                {formatArchiveRemaining(
                                                    archive.remainingFraction
                                                )}
                                            </span>
                                        </button>
                                        {viewedArchiveId === archive.id && (
                                            <div
                                                className={styles.archiveDetails}
                                                data-testid="archive-details"
                                            >
                                                {archivedClues.length === 0 && (
                                                    <span>No questions recorded</span>
                                                )}
                                                {archivedClues.map((clue) => (
                                                    <span key={clue.id}>
                                                        {clue.label} — {clue.answer}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                        <div className={styles.archiveActions}>
                                            <Button
                                                size="small"
                                                data-testid="archive-restore"
                                                onClick={() => restoreArchive(archive)}
                                            >
                                                Restore
                                            </Button>
                                            <Button
                                                size="small"
                                                color="error"
                                                data-testid="archive-delete"
                                                onClick={() => removeArchive(archive.id)}
                                            >
                                                Delete
                                            </Button>
                                        </div>
                                    </div>
                                );
                            })}

                            <Divider />

                            <span className={styles.sectionLabel}>
                                Thermometer pair
                            </span>
                            <div className={styles.thermoRow}>
                                <Tooltip title="Add a thermometer pair">
                                    <Button
                                        variant={
                                            isPlacingThermometer
                                                ? "contained"
                                                : "outlined"
                                        }
                                        color={
                                            isPlacingThermometer
                                                ? "warning"
                                                : "secondary"
                                        }
                                        size="small"
                                        onClick={toggleThermometerPlacement}
                                    >
                                        {isPlacingThermometer
                                            ? "Adding"
                                            : "Add"}
                                    </Button>
                                </Tooltip>
                                <FormControl size="small">
                                    <Select
                                        value={thermometerLength}
                                        onChange={(e) =>
                                            setThermometerLength(
                                                e.target.value as number
                                            )
                                        }
                                        disabled={isPlacingThermometer}
                                    >
                                        <MenuItem value={0.5}>
                                            0.5 mi
                                        </MenuItem>
                                        <MenuItem value={1}>1 mi</MenuItem>
                                        <MenuItem value={2}>2 mi</MenuItem>
                                        <MenuItem value={0}>Custom</MenuItem>
                                    </Select>
                                </FormControl>
                            </div>
                            {thermometerPairs.length > 0 && (
                                <div className={styles.thermoChips}>
                                    {thermometerPairs.map((pair, i) => (
                                        <Chip
                                            key={pair.id}
                                            label={`T${i + 1}`}
                                            size="small"
                                            onDelete={() =>
                                                removeThermometer(pair.id)
                                            }
                                            deleteIcon={<Delete />}
                                            color="secondary"
                                            variant="outlined"
                                        />
                                    ))}
                                </div>
                            )}
                        </div>

                        <Divider />

                        <div className={styles.settingsGroup} data-testid="settings-data">
                            <span className={styles.sectionLabel}>
                                Data
                            </span>
                            <Button
                                size="small"
                                color="error"
                                variant="outlined"
                                data-testid="settings-clear-data"
                                onClick={() => setClearDataOpen(true)}
                            >
                                Clear local data
                            </Button>
                        </div>
                    </div>
                </Popover>
                <Dialog open={clearDataOpen} onClose={() => setClearDataOpen(false)}>
                    <DialogTitle>Clear local data?</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            Removes the active game, past games and display
                            preferences from this device.
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button
                            data-testid="clear-data-cancel"
                            onClick={() => setClearDataOpen(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            data-testid="clear-data-confirm"
                            color="error"
                            variant="contained"
                            onClick={confirmClearLocalData}
                        >
                            Clear
                        </Button>
                    </DialogActions>
                </Dialog>
            </div>
        </div>
    );
}

export default App;
