import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./App.module.css";

import Map, {
    GeolocateControl,
    Layer,
    NavigationControl,
    Source,
} from "react-map-gl/mapbox";
import type {
    MapMouseEvent,
    MapRef,
    ViewStateChangeEvent,
} from "react-map-gl/mapbox";
import "mapbox-gl/dist/mapbox-gl.css";

import { IconButton, useTheme } from "@mui/material";
import { Settings } from "@mui/icons-material";

import { DEFAULT_VIEW_STATE } from "./consts/coordinates";
import { MapStatus, type MapStatusType } from "./consts/mapLayers";
import {
    isLandmarkLayer,
    normalizeLandmarkLayers,
    toggleLandmarkLayer,
    type LandmarkLayer,
} from "./utils/landmarkLayers";
import {
    clearSavedGameRecord,
    loadDisplayPreferences,
    loadSavedState,
    saveDisplayPreferences,
    saveState,
    type SavedState,
} from "./utils/saveState";
import {
    appendArchive,
    archiveGame,
    clearLocalData,
    deleteArchive,
    loadArchives,
    restoreGameSnapshot,
    saveArchives,
    type GameArchive,
} from "./utils/gameArchives";
import { loadAskHintDismissed, saveAskHintDismissed } from "./utils/uiPreferences";
import { useDelayedSave } from "./utils/localPersistence";
import { createSaveGate } from "./utils/saveGate";
import { DEFAULT_MAP_STYLE, mapStyleUrl, type MapStyleId } from "./utils/mapStyles";
import { deriveGameAreas, remainingBounds } from "./utils/gameAreas";
import {
    clueArea,
    parseRadarRadius,
    questionArea,
    radarArea,
    type Clue,
    type CluePoint,
} from "./utils/clues";
import { buildClueBoundaries } from "./utils/clueBoundaries";
import {
    loadQuestionDraft,
    type QuestionDraft,
} from "./utils/questionDraft";
import {
    draftSummary,
    matchingDraft,
    radarDraft,
    thermometerDraft,
} from "./utils/questionDraftPlan";
import type { QuestionKind } from "./utils/questionLabels";
import { landmarkSourceKey } from "./utils/landmarkMatching";
import { districtCandidate } from "./utils/districtMatching";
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
    findPendingQuestion,
    finalizeConfiguredQuestion,
    pendingFinalizedQuestion,
    pendingQuestionTitle,
    removePendingQuestion,
    replacePendingQuestion,
    restorePendingQuestion,
    type PendingQuestion,
} from "./utils/pendingQuestions";
import {
    createQuestionReference,
    buildQuestionMessage,
} from "./utils/shareLinks";
import {
    isAnswerLinkHash,
    resolveAnswerReview,
} from "./utils/answerReview";
import {
    readMapCenter,
    readMapPoint,
    useCrosshairPlacement,
    useLiveLocation,
    useOpeningLocation,
} from "./utils/pointPlacement";
import {
    sameActiveWalk,
    walkProgressFraction,
    walkProgressMiles,
    walkReachedTarget,
    walkWithLocation,
} from "./utils/liveWalk";
import { placementReticleCenter, revealOffset } from "./utils/mapViewport";
import {
    parseThermometerTarget,
    sameThermometerPoint,
    thermometerDistanceMiles,
    thermometerEditGeometryVersion,
    thermometerQuestion,
    thermometerSides,
} from "./utils/thermometerQuestion";
import { applyQuestionEdit } from "./utils/clueEdits";

import { useMapData } from "./hooks/useMapData";
import { useMapLayers } from "./hooks/useMapLayers";
import { useQuestionForms } from "./hooks/useQuestionForms";
import { useDraftSlot } from "./hooks/useDraftSlot";
import { useActiveWalk } from "./hooks/useActiveWalk";
import { useMatchingSelection } from "./hooks/useMatchingSelection";

import AnswerSummary from "./components/AnswerSummary/AnswerSummary";
import CluePanel from "./components/CluePanel/CluePanel";
import AnswerReviewPanel from "./components/SeekerPanel/AnswerReviewPanel";
import TextHandoff from "./components/TextHandoff/TextHandoff";
import panelStyles from "./components/SeekerPanel/panel.module.css";
import MapCrosshair from "./components/MapCrosshair/MapCrosshair";
import SeekerNav from "./components/SeekerNav/SeekerNav";
import SeekerPanel, { type PanelPlacement } from "./components/SeekerPanel/SeekerPanel";
import AskPanel from "./components/SeekerPanel/AskPanel";
import LayersPanel from "./components/SeekerPanel/LayersPanel";
import MatchingPanel from "./components/SeekerPanel/MatchingPanel";
import PendingQuestionPanel from "./components/SeekerPanel/PendingPanel";
import ThermometerPanel from "./components/SeekerPanel/ThermometerPanel";
import RemainingAreaBadge from "./components/RemainingAreaBadge/RemainingAreaBadge";
import AreaOverlays from "./components/SeekerMap/AreaOverlays";
import QuestionOverlays from "./components/SeekerMap/QuestionOverlays";
import MapMarkers from "./components/SeekerMap/MapMarkers";
import { RECORDED_CLUE_BOUNDARY_HIT_LAYER } from "./components/SeekerMap/mapColors";
import SettingsPanel from "./components/SettingsPanel/SettingsPanel";

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN as string;

const ANSWER_SUMMARY_MS = 12_000;

type PanelView =
    | "ask"
    | "radar"
    | "clues"
    | "layers"
    | "matching"
    | "thermometer"
    | "pending"
    | "answer-review";

const PANEL_TITLES: Record<
    Exclude<PanelView, "clues" | "pending" | "answer-review">,
    { kicker: string; title: string }
> = {
    ask: { kicker: "Ask", title: "New question" },
    radar: { kicker: "Ask · Radar", title: "Center & radius" },
    matching: { kicker: "Ask · Matching", title: "Landmark" },
    thermometer: { kicker: "Ask · Thermometer", title: "Walk distance" },
    layers: { kicker: "Map", title: "Layers" },
};
const QUESTION_VIEWS: ReadonlySet<PanelView> = new Set(["radar", "matching", "thermometer"]);

type AppGameState = {
    clues: Clue[];
    pendingQuestions: PendingQuestion[];
    retiredQuestionRefs?: string[];
};

function gameStateFor(
    clues: Clue[],
    pendingQuestions: PendingQuestion[],
    retiredQuestionRefs: string[]
): AppGameState {
    return {
        clues,
        pendingQuestions,
        ...(retiredQuestionRefs.length > 0 ? { retiredQuestionRefs } : {}),
    };
}

const STORAGE_FAILURE_MESSAGE =
    "Couldn’t save the question. Nothing was shared and the link is unavailable.";
const REPLACEMENT_REMINDER =
    "Question replaced. Tell the Hider to use the new link; the previous link can no longer be answered.";

/**
 * Drop an answer-link fragment once its review is dismissed or consumed so
 * opening the exact same generated reply in this tab fires hashchange again.
 * Only the answer fragment is removed; path, search and other hashes stay put.
 */
function clearAnswerRouteFragment(): void {
    if (!isAnswerLinkHash(window.location.hash)) return;
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search}`);
}

type AppProps = {
    toggleDarkMode: () => void;
    isDarkMode: boolean;
};

/**
 * The map-first seeker app. This component composes the map, the question
 * forms, the clue log and settings; the deduction, persistence and reset rules
 * live in their own modules and hooks so they can be exercised directly.
 */
function App({ toggleDarkMode }: AppProps) {
    const theme = useTheme();
    const isDarkMode = theme.palette.mode === "dark";
    const geoControlRef = useRef<mapboxgl.GeolocateControl>(null);
    const mapRef = useRef<MapRef>(null);
    const cluePanelRef = useRef<HTMLElement>(null);
    const radarCenterPinRef = useRef<HTMLDivElement>(null);

    const [viewState, setViewState] = useState(DEFAULT_VIEW_STATE);
    const [landmarkLayers, setLandmarkLayers] = useState<LandmarkLayer[]>([]);
    const [panelView, setPanelView] = useState<PanelView | null>(null);
    const [askHintDismissed, setAskHintDismissed] = useState(loadAskHintDismissed);
    const [currentLocation, setCurrentLocation] = useState<CluePoint | null>(null);
    const [clues, setClues] = useState<Clue[]>([]);
    const [inspectedClueId, setInspectedClueId] = useState<string | null>(null);
    const [overlayVisible, setOverlayVisible] = useState(true);
    const [clueBoundariesVisible, setClueBoundariesVisible] = useState(true);
    const [mapStyle, setMapStyle] = useState<MapStyleId>(DEFAULT_MAP_STYLE);

    // One persisted draft slot. Later question types extend its union without
    // changing the storage key or the game state.
    const [initialDraft] = useState<QuestionDraft | null>(loadQuestionDraft);
    const draftSlot = useDraftSlot(initialDraft);
    const {
        forms,
        patch,
        update,
        resetAll,
        resetRadar,
        resetMatching,
        resetThermometer,
        resetPlacement,
        setRadarPointPlacement,
        setMatchingPointPlacement,
        setThermometerPointPlacement,
        loadNewQuestion,
        loadClue,
        loadPendingQuestion,
    } = useQuestionForms(initialDraft);
    const {
        radarCenter,
        radarRadius,
        isPlacingRadar,
        radarPreviewAnswer,
        matchingCategory,
        matchingAnchor,
        matchingChosenKey,
        isPlacingMatching,
        matchingPreviewAnswer,
        thermometerStart,
        thermometerFinish,
        thermometerTarget,
        thermometerPlacing,
        thermometerError,
        thermometerPreviewAnswer,
    } = forms;

    // A live walk is deliberately separate from the draft slot: closing the
    // panel or configuring another question never interrupts it.
    const { activeWalk, setActiveWalk, adopt: adoptActiveWalk } = useActiveWalk();
    const [replacingKind, setReplacingKind] = useState<QuestionKind | null>(null);
    const [questionSession, setQuestionSession] = useState(0);
    const [capturedLocation, setCapturedLocation] = useState<CluePoint | null>(null);
    const [editingClueId, setEditingClueId] = useState<string | null>(null);
    const crosshairMode = useCrosshairPlacement();
    const placementActive = isPlacingRadar || isPlacingMatching ||
        thermometerPlacing !== null;
    const [reticleCenter, setReticleCenter] = useState<{ x: number; y: number } | null>(
        null
    );

    // Questions waiting for a reply live beside the clues. They are part of the
    // saved game but never constrain the search until answered.
    const [pendingQuestions, setPendingQuestions] = useState<PendingQuestion[]>([]);
    const [retiredQuestionRefs, setRetiredQuestionRefs] = useState<string[]>([]);
    // One reference is reserved per finalized question so Ask and the saved
    // awaiting-question screen keep the same handoff subject across the move.
    const [activeQuestionRef, setActiveQuestionRef] = useState(
        createQuestionReference
    );
    const [savedPendingView, setSavedPendingView] = useState<string | null>(null);
    const [editingPendingId, setEditingPendingId] = useState<string | null>(null);
    const [editingPendingKind, setEditingPendingKind] =
        useState<QuestionKind | null>(null);
    const [correctionReference, setCorrectionReference] = useState<string | null>(
        null
    );
    const [correctionError, setCorrectionError] = useState<string | null>(null);
    const [replacementNotice, setReplacementNotice] = useState<string | null>(null);
    const [panelNotice, setPanelNotice] = useState<string | null>(null);
    const [answerReviewInput, setAnswerReviewInput] = useState<string | null>(null);
    const [answerReviewRecordError, setAnswerReviewRecordError] =
        useState<string | null>(null);
    const [gameLoaded, setGameLoaded] = useState(false);

    useLayoutEffect(() => {
        if (!placementActive || !crosshairMode) return;
        const update = () => {
            const sheet = cluePanelRef.current?.getBoundingClientRect();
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
        if (cluePanelRef.current) observer.observe(cluePanelRef.current);
        window.addEventListener("resize", update);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", update);
        };
    }, [
        placementActive,
        crosshairMode,
        panelView,
        pendingQuestions.length,
    ]);

    const [viewingPendingId, setViewingPendingId] = useState<string | null>(null);
    const [answerSummary, setAnswerSummary] = useState<AnswerRecord | null>(null);
    // Set only when the summary came from a pending question, so Undo also
    // puts that question back into the queue.
    const [undoRestoresPending, setUndoRestoresPending] =
        useState<PendingQuestion | null>(null);

    const [settingsAnchorEl, setSettingsAnchorEl] = useState<HTMLElement | null>(null);
    const settingsOpen = Boolean(settingsAnchorEl);
    const [archives, setArchives] = useState<GameArchive[]>([]);
    const [viewedArchiveId, setViewedArchiveId] = useState<string | null>(null);
    const [clearDataOpen, setClearDataOpen] = useState(false);

    const { playableArea, supDistrictData } = useMapData();
    const { visibleLayers, layerGroups, clueBoundaryCells } =
        useMapLayers(landmarkLayers, matchingCategory);

    const gameAreas = useMemo(
        () => playableArea ? deriveGameAreas(clues, playableArea) : null,
        [clues, playableArea]
    );
    const searchArea = gameAreas?.searchArea ?? null;
    const remaining = gameAreas?.remaining ?? null;
    const eliminatedArea = gameAreas?.eliminated ?? null;
    const clueHistory = gameAreas?.history ?? null;
    // The first chronological answer that emptied the area owns the conflict;
    // a later answer is never blamed just because it is most recent.
    const conflictCauseId = gameAreas?.conflictCauseId ?? null;
    const conflictingClueIds = gameAreas?.conflictingClueIds ?? [];
    const hasActiveClues = gameAreas?.hasActiveClues ?? false;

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
    const hasClueBoundaries = clueBoundaryCells.length > 0 ||
        (recordedClueBoundaries?.features.length ?? 0) > 0;

    const radarRadiusMiles = parseRadarRadius(radarRadius);
    const radarPreview = useMemo(
        () => radarCenter && radarRadiusMiles !== null && playableArea
            ? radarArea(radarCenter, radarRadiusMiles, playableArea)
            : null,
        [radarCenter, radarRadiusMiles, playableArea]
    );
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

    const matching = useMatchingSelection({
        supDistrictData,
        category: matchingCategory,
        anchor: matchingAnchor,
        chosenKey: matchingChosenKey,
        layerGroups,
    });
    const matchingOutcomes = useMemo(
        () => matching.question && playableArea
            ? previewQuestionOutcomes(matching.question, previewClues, playableArea)
            : null,
        [matching.question, playableArea, previewClues]
    );
    const matchingOutcomeArea = panelView === "matching" && matchingOutcomes
        ? matchingOutcomes[matchingPreviewAnswer].area
        : null;

    // A live walk owns its fixed start and target, so panel fields and map
    // geometry read the walk while it exists and the manual draft otherwise.
    // Correcting a recorded clue borrows the same fields without touching the
    // walk or any open draft.
    const editingThermometer = editingClue?.kind === "thermometer" ? editingClue : null;
    const borrowingThermometerForm =
        editingThermometer !== null || editingPendingId !== null;
    const thermometerStartPoint = borrowingThermometerForm
        ? thermometerStart
        : activeWalk ? activeWalk.start : thermometerStart;
    const thermometerFinishPoint = borrowingThermometerForm
        ? thermometerFinish
        : activeWalk ? activeWalk.finish : thermometerFinish;
    const thermometerTargetValue = borrowingThermometerForm
        ? thermometerTarget
        : activeWalk ? activeWalk.target : thermometerTarget;
    const thermometerTargetMiles = parseThermometerTarget(thermometerTargetValue);
    const thermometerMiles = thermometerStartPoint && thermometerFinishPoint
        ? thermometerDistanceMiles(thermometerStartPoint, thermometerFinishPoint)
        : null;
    const thermometerCoincident = thermometerStartPoint !== null &&
        thermometerFinishPoint !== null &&
        sameThermometerPoint(thermometerStartPoint, thermometerFinishPoint);
    const thermometerGeometry = thermometerEditGeometryVersion(
        editingThermometer?.thermometer,
        thermometerStartPoint,
        thermometerFinishPoint
    );
    const thermometerSideAreas = useMemo(
        () => thermometerStartPoint && thermometerFinishPoint
            ? thermometerSides(
                thermometerStartPoint,
                thermometerFinishPoint,
                thermometerGeometry
            )
            : null,
        [thermometerStartPoint, thermometerFinishPoint, thermometerGeometry]
    );
    const thermometer = useMemo<ConfiguredQuestion | null>(
        () => thermometerStartPoint && thermometerFinishPoint && thermometerTargetMiles !== null
            ? thermometerQuestion(
                thermometerStartPoint,
                thermometerFinishPoint,
                thermometerTargetMiles,
                thermometerGeometry
            )
            : null,
        [
            thermometerStartPoint,
            thermometerFinishPoint,
            thermometerTargetMiles,
            thermometerGeometry,
        ]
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
        editingPendingId === null &&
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
        (activeWalk === null || activeWalk.finishConfirmed || editingPendingId !== null);

    // A live walk reacquires location whenever it is active, including after a
    // reload, and keeps tracking while other panels are in use.
    const { point: walkLocation, status: walkLocationStatus } =
        useLiveLocation(activeWalk !== null);
    const trackedWalkLocation = walkLocation ?? currentLocation;

    const { status: locationStatus } = useOpeningLocation({
        active: panelView === "radar" && editingRadarId === null && editingPendingId === null,
        session: questionSession,
        hasPoint: radarCenter !== null,
        knownPoint: currentLocation,
        onLocated: (point) => {
            setCapturedLocation(point);
            // A manual pick wins: only fill an empty center with a GPS fix.
            update((current) => ({
                radarCenter: current.radarCenter ?? point,
            }));
        },
    });

    const { status: thermometerLocationStatus } = useOpeningLocation({
        active: panelView === "thermometer" && editingClueId === null && editingPendingId === null,
        session: questionSession,
        hasPoint: activeWalk !== null || thermometerStart !== null,
        knownPoint: currentLocation,
        onLocated: (point) => {
            // The start is captured once and can be re-placed manually; the
            // finish is never taken from GPS.
            update((current) => ({
                thermometerStart: current.thermometerStart ?? point,
            }));
        },
    });

    const { status: matchingLocationStatus } = useOpeningLocation({
        active: panelView === "matching" && editingClueId === null && editingPendingId === null,
        session: questionSession,
        hasPoint: matchingAnchor !== null,
        knownPoint: currentLocation,
        onLocated: (point) => {
            // A manual point is captured above; this only fills an empty anchor.
            update((current) => ({
                matchingAnchor: current.matchingAnchor ?? point,
            }));
        },
    });

    useEffect(() => {
        // Only the new-question form writes the draft. Editing a clue or
        // correcting an awaiting question borrows the same fields and must
        // never replace saved work.
        if (
            panelView !== "radar" ||
            editingClueId !== null ||
            editingPendingId !== null
        ) {
            return;
        }
        draftSlot.sync(radarDraft(radarCenter, radarRadius), "radar");
    }, [
        panelView,
        editingClueId,
        editingPendingId,
        radarCenter,
        radarRadius,
        draftSlot.sync,
    ]);

    useEffect(() => {
        if (
            panelView !== "thermometer" ||
            activeWalk ||
            editingClueId !== null ||
            editingPendingId !== null
        ) {
            return;
        }
        draftSlot.sync(
            thermometerDraft(thermometerStart, thermometerFinish, thermometerTarget),
            "thermometer"
        );
    }, [
        panelView,
        activeWalk,
        editingClueId,
        editingPendingId,
        thermometerStart,
        thermometerFinish,
        thermometerTarget,
        draftSlot.sync,
    ]);

    useEffect(() => {
        if (
            panelView !== "matching" ||
            editingClueId !== null ||
            editingPendingId !== null
        ) {
            return;
        }
        const selection = matching.selection
            ? {
                sourceKey: matching.selection.sourceKey,
                label: matching.selection.label,
                point: matching.selection.point,
            }
            : null;
        draftSlot.sync(
            matchingDraft(matchingCategory, matchingAnchor, selection),
            "matching"
        );
    }, [
        panelView,
        editingClueId,
        editingPendingId,
        matchingCategory,
        matchingAnchor,
        matching.selection,
        draftSlot.sync,
    ]);

    useEffect(() => {
        if (!activeWalk || !trackedWalkLocation) return;
        const next = walkWithLocation(activeWalk, trackedWalkLocation);
        if (sameActiveWalk(next, activeWalk)) return;
        setActiveWalk(next);
    }, [activeWalk, trackedWalkLocation, setActiveWalk]);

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
        const saved = loadSavedState();
        const preferences = loadDisplayPreferences();
        setArchives(loadArchives());
        if (preferences) {
            setLandmarkLayers(normalizeLandmarkLayers(preferences.landmarkLayers));
            setClueBoundariesVisible(preferences.clueBoundariesVisible);
            setOverlayVisible(preferences.overlayVisible);
            setViewState(preferences.viewState);
            setMapStyle(preferences.mapStyle);
        }
        if (saved) applySavedGame(saved);
        setGameLoaded(true);
    }, []);

    useEffect(() => {
        // Activate as soon as the control is loaded
        geoControlRef.current?.trigger();
    }, [geoControlRef.current]);

    const gameState = useMemo<AppGameState>(
        () => gameStateFor(clues, pendingQuestions, retiredQuestionRefs),
        [clues, pendingQuestions, retiredQuestionRefs]
    );
    const preferences = useMemo(() => ({
        isDarkMode,
        landmarkLayers,
        overlayVisible,
        clueBoundariesVisible,
        mapStyle,
        viewState,
    }), [
        isDarkMode,
        landmarkLayers,
        overlayVisible,
        clueBoundariesVisible,
        mapStyle,
        viewState,
    ]);
    // Display preferences are saved separately from the game, and both flush
    // their latest value when the page is hidden or closed. One scoped gate
    // stops both writers while local data is being cleared.
    const saveGate = useRef(createSaveGate()).current;
    const persistGame = useMemo(() => saveGate.guard(saveState), [saveGate]);
    const persistPreferences = useMemo(
        () => saveGate.guard(saveDisplayPreferences),
        [saveGate]
    );
    const commitGame = useDelayedSave(gameState, persistGame);
    useDelayedSave(preferences, persistPreferences);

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

    function updateClue(updated: Clue) {
        setClues((current) => current.map((clue) =>
            clue.id === updated.id ? updated : clue
        ));
    }

    function removeClue(id: string) {
        setClues((current) => current.filter((clue) => clue.id !== id));
    }

    /** Persist the next game snapshot synchronously before exposing its UI. */
    function persistGameSnapshot(
        nextClues: Clue[],
        nextPending: PendingQuestion[],
        nextRetired: string[] = retiredQuestionRefs
    ): boolean {
        return commitGame(gameStateFor(nextClues, nextPending, nextRetired));
    }

    function clearFinalizedQuestionForms(kind: QuestionKind) {
        if (kind === "radar") {
            draftSlot.clear();
            resetRadar();
            patch({ matchingCategory: null });
            return;
        }
        if (kind === "matching") {
            draftSlot.clear();
            resetMatching();
            return;
        }
        // The walk never owned the draft slot, so keep a separate draft.
        if (activeWalk === null) draftSlot.clear();
        setActiveWalk(null);
        resetThermometer();
        patch({ matchingCategory: null });
    }

    /**
     * Persist an Ask question as Awaiting answer synchronously before the
     * handoff/copy exposes its link. On failure nothing is saved or exposed.
     */
    function prepareNewQuestionShare(
        kind: QuestionKind,
        question: ConfiguredQuestion
    ): string {
        const id = activeQuestionRef;
        const existing = findPendingQuestion(pendingQuestions, id);
        const nextPending = existing
            ? pendingQuestions
            : addPendingQuestion(pendingQuestions, question, { id });
        const saved = findPendingQuestion(nextPending, id);
        const finalized = saved ? pendingFinalizedQuestion(saved) : null;
        if (!saved || !finalized) {
            throw new Error("Couldn’t prepare the question link. Nothing was shared.");
        }
        if (!existing && !persistGameSnapshot(clues, nextPending)) {
            throw new Error(STORAGE_FAILURE_MESSAGE);
        }
        if (!existing) setPendingQuestions(nextPending);
        clearFinalizedQuestionForms(kind);
        setSavedPendingView(id);
        setViewingPendingId(id);
        setEditingPendingId(null);
        setEditingPendingKind(null);
        setCorrectionReference(null);
        setCorrectionError(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        return buildQuestionMessage(finalized);
    }

    /** Reuse the frozen payload/reference of an already-saved awaiting question. */
    function preparePendingShare(id: string): string {
        const pending = findPendingQuestion(pendingQuestions, id);
        if (!pending) {
            throw new Error("This question is no longer awaiting an answer.");
        }
        const finalized = pendingFinalizedQuestion(pending);
        if (!finalized) {
            throw new Error("Couldn’t prepare this question link. Nothing was shared.");
        }
        return buildQuestionMessage(finalized);
    }

    function startPendingCorrection(pending: PendingQuestion) {
        if (!findPendingQuestion(pendingQuestions, pending.id)) return;
        setEditingClueId(null);
        setEditingPendingId(pending.id);
        setEditingPendingKind(pending.question.kind);
        setCorrectionReference(createQuestionReference());
        setCorrectionError(null);
        setSavedPendingView(null);
        setViewingPendingId(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        setReplacingKind(null);
        loadPendingQuestion(pending.question);
        setPanelView(pending.question.kind);
    }

    function cancelPendingCorrection() {
        const originalId = editingPendingId;
        setEditingPendingId(null);
        setEditingPendingKind(null);
        setCorrectionReference(null);
        setCorrectionError(null);
        resetAll();
        if (originalId && findPendingQuestion(pendingQuestions, originalId)) {
            setSavedPendingView(originalId);
            setViewingPendingId(originalId);
            if (!panelView || !QUESTION_VIEWS.has(panelView)) {
                setPanelView("pending");
            }
            return;
        }
        setSavedPendingView(null);
        setViewingPendingId(null);
        setPanelView(null);
    }

    /**
     * Replace an awaiting question atomically: the corrected question enters,
     * the original reference retires, and one synchronous write commits both.
     */
    function replacePendingFromForm(
        kind: QuestionKind,
        question: ConfiguredQuestion | null
    ) {
        if (!editingPendingId) return;
        if (!question) {
            setCorrectionError("Finish the question before replacing it.");
            return;
        }
        const oldId = editingPendingId;
        const oldPending = findPendingQuestion(pendingQuestions, oldId);
        if (!oldPending) {
            const answeredClue = clues.find((clue) => clue.reference === oldId);
            if (answeredClue) {
                // The answer arrived while editing: keep the clue and continue
                // in the existing clue-edit flow instead of replacing it.
                setEditingPendingId(null);
                setEditingPendingKind(null);
                setCorrectionReference(null);
                setCorrectionError(null);
                setSavedPendingView(null);
                setViewingPendingId(null);
                setReplacementNotice(null);
                editClue(answeredClue);
                setPanelNotice(
                    "This question was already answered. The recorded clue was kept; correct it with the clue editor."
                );
                return;
            }
        }
        const newRef = correctionReference ?? createQuestionReference();
        const replacement = replacePendingQuestion(
            pendingQuestions,
            oldId,
            question,
            { id: newRef }
        );
        const nextPending = replacement
            ? replacement.pending
            : addPendingQuestion(pendingQuestions, question, { id: newRef });
        const nextRetired = replacement && !retiredQuestionRefs.includes(oldId)
            ? [...retiredQuestionRefs, oldId]
            : retiredQuestionRefs;
        if (!persistGameSnapshot(clues, nextPending, nextRetired)) {
            setCorrectionError(STORAGE_FAILURE_MESSAGE);
            return;
        }
        setPendingQuestions(nextPending);
        setRetiredQuestionRefs(nextRetired);
        setEditingPendingId(null);
        setEditingPendingKind(null);
        setCorrectionReference(null);
        setCorrectionError(null);
        resetAll();
        setSavedPendingView(newRef);
        setViewingPendingId(newRef);
        setReplacementNotice(REPLACEMENT_REMINDER);
        setPanelNotice(null);
        setPanelView(kind);
    }

    const openAnswerRouteRef = useRef<(input: string) => void>(() => {});
    openAnswerRouteRef.current = (input: string) => {
        setAnswerReviewInput(input);
        setAnswerReviewRecordError(null);
        setPanelView("answer-review");
        setReplacingKind(null);
        setInspectedClueId(null);
        if (editingPendingId === null) {
            setViewingPendingId(null);
            setSavedPendingView(null);
        }
        if (editingClueId !== null) {
            setEditingClueId(null);
            resetAll();
        }
    };

    useEffect(() => {
        const handleHashChange = () => {
            if (!isAnswerLinkHash(window.location.hash)) return;
            openAnswerRouteRef.current(window.location.href);
        };
        window.addEventListener("hashchange", handleHashChange);
        if (gameLoaded) handleHashChange();
        return () => window.removeEventListener("hashchange", handleHashChange);
    }, [gameLoaded]);

    function dismissAnswerReview() {
        clearAnswerRouteFragment();
        setAnswerReviewInput(null);
        setAnswerReviewRecordError(null);
        if (editingPendingId !== null) {
            setPanelView(editingPendingKind ?? "pending");
            return;
        }
        setPanelView(null);
    }

    function recordReviewedAnswer() {
        if (answerReviewInput === null) return;
        if (!playableArea) {
            setAnswerReviewRecordError("The map isn’t ready yet. Nothing was recorded.");
            return;
        }
        const current = resolveAnswerReview(
            answerReviewInput,
            { pendingQuestions, clues, retiredQuestionRefs },
            archives
        );
        if (current.status !== "ready") {
            setAnswerReviewRecordError(
                "This question is no longer awaiting an answer. Nothing was recorded."
            );
            return;
        }
        const result = answerPendingQuestion(
            pendingQuestions,
            current.pending.id,
            clues,
            playableArea,
            current.answer
        );
        if (!result) {
            setAnswerReviewRecordError(
                "This question is no longer awaiting an answer. Nothing was recorded."
            );
            return;
        }
        if (!persistGameSnapshot(result.clues, result.pending)) {
            setAnswerReviewRecordError(
                "Couldn’t save the recorded answer. Nothing was changed."
            );
            return;
        }
        const correctingThis = editingPendingId === current.pending.id;
        clearAnswerRouteFragment();
        setClues(result.clues);
        setPendingQuestions(result.pending);
        setAnswerSummary(result.record);
        setUndoRestoresPending(current.pending);
        setAnswerReviewInput(null);
        setAnswerReviewRecordError(null);
        if (savedPendingView === current.pending.id) setSavedPendingView(null);
        if (viewingPendingId === current.pending.id) setViewingPendingId(null);
        patch({ matchingCategory: null });
        if (correctingThis) {
            setPanelView(editingPendingKind ?? "pending");
        } else if (editingPendingId !== null) {
            setPanelView(editingPendingKind ?? "pending");
        } else {
            setPanelView(null);
        }
    }

    /** Hand the answer to the map with a brief result and Undo. */
    function recordAnswer(question: ConfiguredQuestion, answer: QuestionAnswer) {
        if (!playableArea) return false;
        const { clues: next, record } = recordQuestionAnswer(
            question,
            clues,
            playableArea,
            answer
        );
        setClues(next);
        setAnswerSummary(record);
        setUndoRestoresPending(null);
        return true;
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
        if (!radarQuestion) return;
        // The answer is recorded through the same preview deduction, then the
        // panel closes to the map with a brief result and Undo.
        if (!recordAnswer(radarQuestion, answer)) return;
        draftSlot.clear();
        resetRadar();
        patch({ matchingCategory: null });
        setPanelView(null);
    }

    /** Freeze the configured Radar question without recording an answer. */
    function setAsideRadar() {
        if (!radarQuestion) return;
        setPendingQuestions((current) => addPendingQuestion(current, radarQuestion));
        draftSlot.clear();
        resetRadar();
        patch({ matchingCategory: null });
        setSavedPendingView(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        setActiveQuestionRef(createQuestionReference());
        setPanelView(null);
    }

    function openPending(id: string) {
        if (!pendingQuestions.some((question) => question.id === id)) return;
        setEditingPendingId(null);
        setEditingPendingKind(null);
        setCorrectionReference(null);
        setCorrectionError(null);
        setSavedPendingView(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        setViewingPendingId(id);
        patch({ matchingCategory: null });
        setPanelView("pending");
    }

    function discardPending(id: string) {
        setPendingQuestions((current) => removePendingQuestion(current, id));
        if (savedPendingView === id) {
            setSavedPendingView(null);
            setReplacementNotice(null);
        }
        if (editingPendingId === id) {
            setEditingPendingId(null);
            setEditingPendingKind(null);
            setCorrectionReference(null);
            setCorrectionError(null);
            resetAll();
        }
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
        if (savedPendingView === id) setSavedPendingView(null);
        if (editingPendingId === id) {
            setEditingPendingId(null);
            setEditingPendingKind(null);
            setCorrectionReference(null);
            setCorrectionError(null);
        }
        setReplacementNotice(null);
        setPanelNotice(null);
        patch({ matchingCategory: null });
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

    function saveMatching(answer: Clue["answer"]) {
        if (!matching.question || isPlacingMatching) return;
        // The answer goes through the same preview deduction the map uses, so
        // the recorded territory cannot drift from the shown region.
        if (!recordAnswer(matching.question, answer)) return;
        draftSlot.clear();
        resetMatching();
        setPanelView(null);
    }

    /** Freeze the proposed landmark or district without recording a reply. */
    function setAsideMatching() {
        const question = matching.question;
        if (!question) return;
        setPendingQuestions((current) => addPendingQuestion(current, question));
        draftSlot.clear();
        resetMatching();
        setSavedPendingView(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        setActiveQuestionRef(createQuestionReference());
        setPanelView(null);
    }

    /** Clear only the borrowed editor fields; saved drafts and walks stay put. */
    function resetClueEditFields() {
        setEditingClueId(null);
        resetAll();
    }

    /** Persist an in-place correction without moving the answer in history. */
    function finishClueEdit(updated: Clue) {
        updateClue(updated);
        resetClueEditFields();
        setInspectedClueId(updated.id);
        setPanelView("clues");
    }

    function cancelClueEdit() {
        resetClueEditFields();
        setPanelView("clues");
    }

    function saveMatchingEdits() {
        if (editingClue?.kind !== "matching" || !matching.question) return;
        finishClueEdit(applyQuestionEdit(editingClue, matching.question));
    }

    function saveThermometerEdits() {
        if (editingClue?.kind !== "thermometer" || !thermometer) return;
        finishClueEdit(applyQuestionEdit(editingClue, thermometer));
    }

    /**
     * Promote a configured start and target into a live walk. The walk then
     * lives outside the draft slot, so another question can use the draft
     * without interrupting the walk.
     */
    function startThermometerWalk() {
        if (!canStartWalk || !thermometerStart || thermometerTargetMiles === null) return;
        setActiveWalk({
            start: { ...thermometerStart },
            target: thermometerTarget,
            finish: trackedWalkLocation ? { ...trackedWalkLocation } : null,
            finishSource: "live",
            finishConfirmed: false,
        });
        draftSlot.clear();
        resetThermometer();
    }

    function confirmThermometerFinish() {
        if (!activeWalk || !canConfirmWalkFinish) return;
        setActiveWalk({ ...activeWalk, finishConfirmed: true });
        patch({ thermometerError: null });
    }

    /** Hand the finish back to the seeker without silently re-confirming it. */
    function adjustThermometerFinish() {
        if (!activeWalk) return;
        setActiveWalk({
            ...activeWalk,
            finishConfirmed: false,
            finishSource: "manual",
        });
        patch({ thermometerPlacing: null, thermometerError: null });
    }

    /** Cancelling removes only the walk; a separate draft stays untouched. */
    function cancelThermometerWalk() {
        setActiveWalk(null);
        patch({
            thermometerPlacing: null,
            thermometerError: null,
            thermometerPreviewAnswer: "keep",
        });
    }

    function placeThermometerEndpoint(point: CluePoint) {
        const endpoint = thermometerPlacing;
        if (!endpoint) return;
        if (
            activeWalk &&
            editingClue?.kind !== "thermometer" &&
            editingPendingId === null
        ) {
            // A live walk keeps its start fixed; only the finish may be
            // corrected, and a manual correction still needs confirming.
            if (endpoint !== "finish") return;
            if (sameThermometerPoint(point, activeWalk.start)) {
                patch({ thermometerError: "Start and finish must be different points." });
                return;
            }
            setActiveWalk({
                ...activeWalk,
                finish: { ...point },
                finishSource: "manual",
                finishConfirmed: false,
            });
            patch({ thermometerPlacing: null, thermometerError: null });
            return;
        }
        const other = endpoint === "start" ? thermometerFinish : thermometerStart;
        if (other && sameThermometerPoint(point, other)) {
            patch({ thermometerError: "Start and finish must be different points." });
            return;
        }
        patch(endpoint === "start"
            ? { thermometerStart: point, thermometerPlacing: null, thermometerError: null }
            : { thermometerFinish: point, thermometerPlacing: null, thermometerError: null });
    }

    function confirmThermometerCrosshair() {
        const point = crosshairPoint();
        if (!point) return;
        placeThermometerEndpoint(point);
    }

    function saveThermometer(answer: QuestionAnswer) {
        if (!thermometer || !canAnswerThermometer) return;
        // Hotter keeps the finish side, Colder excludes it. The shared record
        // seam produces the same deduction the preview showed.
        if (!recordAnswer(thermometer, answer)) return;
        // A live walk lives outside the draft slot, so another question's
        // draft must survive answering it.
        if (activeWalk === null) draftSlot.clear();
        setActiveWalk(null);
        resetThermometer();
        patch({ matchingCategory: null });
        setPanelView(null);
    }

    /** Freeze a confirmed walk as awaiting answer, then clear its live state. */
    function setAsideThermometer() {
        if (!thermometer || !canAnswerThermometer) return;
        setPendingQuestions((current) => addPendingQuestion(current, thermometer));
        // The walk never owned the draft slot, so keep a separate draft.
        if (activeWalk === null) draftSlot.clear();
        setActiveWalk(null);
        resetThermometer();
        patch({ matchingCategory: null });
        setSavedPendingView(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        setActiveQuestionRef(createQuestionReference());
        setPanelView(null);
    }

    /**
     * Discard the saved draft and every borrowed question field. Closing the
     * panel is the only difference between the Ask banner and a question panel.
     */
    function discardDraft(closePanelAfter: boolean) {
        draftSlot.clear();
        setReplacingKind(null);
        setCapturedLocation(null);
        setSavedPendingView(null);
        setCorrectionError(null);
        setPanelNotice(null);
        setActiveQuestionRef(createQuestionReference());
        resetAll();
        if (closePanelAfter) setPanelView(null);
    }

    function moveMatchingPoint(point: CluePoint) {
        // An intentional move recalculates the proposal; a marker override
        // belongs to the old point and must not silently label the new one.
        patch({
            matchingAnchor: point,
            matchingChosenKey: null,
            isPlacingMatching: false,
        });
    }

    function chooseMatchingCategory(category: MapStatusType) {
        patch({
            matchingCategory: isLandmarkLayer(category) ? category : null,
            matchingChosenKey: null,
            matchingPreviewAnswer: "keep",
        });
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
        update((current) => ({
            matchingAnchor: current.matchingAnchor ?? point,
            matchingChosenKey: candidate.sourceKey,
            isPlacingMatching: false,
        }));
    }

    /**
     * Open the shared editor for any recorded question. The editor borrows
     * that question type's form while leaving the saved draft and live walk
     * untouched; only Save writes a corrected clue back.
     */
    function editClue(clue: Clue) {
        setEditingClueId(clue.id);
        setEditingPendingId(null);
        setEditingPendingKind(null);
        setCorrectionReference(null);
        setCorrectionError(null);
        setSavedPendingView(null);
        setViewingPendingId(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        setInspectedClueId(clue.id);
        setReplacingKind(null);
        loadClue(clue);
        setPanelView(clue.kind);
    }

    /**
     * Resolve a map tap on a painted clue outline back to that clue. The hit
     * layer is deliberately wider than the visible stroke, but it is still the
     * real rendered boundary rather than a point-in-region shortcut.
     */
    function clueIdAtMapPoint(event: MapMouseEvent): string | null {
        if (!clueBoundariesVisible) return null;
        const features = event.target.queryRenderedFeatures(event.point, {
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
        setReplacingKind(null);
        setViewingPendingId(null);
        setInspectedClueId(id);
        setPanelView("clues");
    }

    function placeRadarPoint(point: CluePoint) {
        patch({ radarCenter: point, isPlacingRadar: false });
    }

    function handleMapClick(event: MapMouseEvent) {
        const point = { longitude: event.lngLat.lng, latitude: event.lngLat.lat };
        if (isPlacingRadar) {
            // Phones position a fixed crosshair instead of tapping the point.
            if (crosshairMode) return;
            placeRadarPoint(point);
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
            matchingCategory === MapStatus.SUPERVISOR_DISTRICTS &&
            supDistrictData
        ) {
            // Choosing another district is immediate and never opens a popup.
            const candidate = districtCandidate(supDistrictData.features, point);
            if (candidate) {
                selectMatchingDistrict(point);
                return;
            }
        }
        if (panelView === null || panelView === "clues" || panelView === "layers") {
            const clueId = clueIdAtMapPoint(event);
            if (clueId !== null) {
                inspectClueFromMap(clueId);
            }
        }
    }

    function selectLandmark(layer: LandmarkLayer, point: CluePoint) {
        if (isPlacingRadar) {
            if (crosshairMode) return;
            placeRadarPoint(point);
            return;
        }
        if (thermometerPlacing) {
            if (crosshairMode) return;
            placeThermometerEndpoint(point);
            return;
        }
        if (panelView === "matching" && matchingCategory === layer) {
            // Tapping a marker overrides the proposed landmark without
            // leaving the question.
            patch({
                matchingChosenKey: landmarkSourceKey(layer, point),
                isPlacingMatching: false,
            });
        }
    }

    function dismissAskHint() {
        saveAskHintDismissed(true);
        setAskHintDismissed(true);
    }

    function applySavedGame(saved: SavedState) {
        setClues(saved.clues);
        setPendingQuestions(saved.pendingQuestions ?? []);
        setRetiredQuestionRefs(saved.retiredQuestionRefs ?? []);
    }

    /** Leave every question surface without touching the active game. */
    function resetTransientQuestionState() {
        resetAll();
        setEditingClueId(null);
        setEditingPendingId(null);
        setEditingPendingKind(null);
        setCorrectionReference(null);
        setCorrectionError(null);
        setSavedPendingView(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        if (answerReviewInput !== null) clearAnswerRouteFragment();
        setAnswerReviewInput(null);
        setAnswerReviewRecordError(null);
        setPanelView(null);
        setViewedArchiveId(null);
        setReplacingKind(null);
        setCapturedLocation(null);
        setViewingPendingId(null);
        setAnswerSummary(null);
        setUndoRestoresPending(null);
    }

    function resetGameplay() {
        draftSlot.clear();
        setActiveWalk(null);
        setClues([]);
        setPendingQuestions([]);
        setRetiredQuestionRefs([]);
        resetTransientQuestionState();
    }

    function startNewGame() {
        const archive = archiveGame(
            gameState,
            gameAreas?.archivedRemainingFraction ?? null
        );
        if (archive) {
            const next = appendArchive(archives, archive);
            saveArchives(next);
            setArchives(next);
        }
        // Drop any fields only known to later tickets along with this game.
        clearSavedGameRecord();
        saveState({ clues: [], pendingQuestions: [] });
        resetGameplay();
        setSettingsAnchorEl(null);
    }

    function restoreArchive(archive: GameArchive) {
        const displaced = archiveGame(
            gameState,
            gameAreas?.archivedRemainingFraction ?? null
        );
        const remainingArchives = deleteArchive(archives, archive.id);
        const next = displaced ? appendArchive(remainingArchives, displaced) : remainingArchives;
        if (!restoreGameSnapshot(archive)) return;
        const restored = loadSavedState();
        if (!restored) return;
        saveArchives(next);
        setArchives(next);
        applySavedGame(restored);
        resetTransientQuestionState();
        draftSlot.reload();
        adoptActiveWalk();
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
        // Stop the debounced writers before the reload so the pagehide flush
        // cannot write the old game back after clearing.
        saveGate.suspend();
        clearLocalData();
        setClearDataOpen(false);
        window.location.reload();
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
        if (editingPendingId !== null) {
            setEditingPendingId(null);
            setEditingPendingKind(null);
            setCorrectionReference(null);
            setCorrectionError(null);
            resetAll();
            setSavedPendingView(null);
            setViewingPendingId(null);
            setPanelNotice(null);
            setPanelView(null);
            return;
        }
        if (panelView === "radar") setRadarPointPlacement(false);
        if (panelView === "thermometer") patch({ thermometerPlacing: null });
        if (panelView === "matching") {
            setMatchingPointPlacement(false);
            // Closing exits the question, so its temporary layer and proposal
            // disappear; the saved draft restores them on resume.
            patch({ matchingChosenKey: null });
        }
        if (panelView === "answer-review") {
            clearAnswerRouteFragment();
            setAnswerReviewInput(null);
            setAnswerReviewRecordError(null);
        }
        setReplacingKind(null);
        setInspectedClueId(null);
        setViewingPendingId(null);
        setSavedPendingView(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        // Closing exits the question, so a temporary question layer is dismissed.
        patch({ matchingCategory: null });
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
        if (editingPendingId !== null) {
            setEditingPendingId(null);
            setEditingPendingKind(null);
            setCorrectionReference(null);
            setCorrectionError(null);
            resetAll();
        }
        if (panelView === "answer-review") {
            clearAnswerRouteFragment();
            setAnswerReviewInput(null);
            setAnswerReviewRecordError(null);
        }
        resetPlacement();
        setReplacingKind(null);
        if (view !== "clues") setInspectedClueId(null);
        setViewingPendingId(null);
        setSavedPendingView(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        if (view === "ask") patch({ matchingCategory: null });
        setPanelView(view);
    }

    /**
     * Open the clue log on the answer that emptied the area. The recorded
     * answers stay in place so the seeker can inspect, correct or undo one
     * without losing the rest of the game.
     */
    function reviewConflict() {
        patch({ isPlacingRadar: false });
        setReplacingKind(null);
        setPanelView("clues");
        setInspectedClueId(conflictCauseId);
    }

    function openQuestion(kind: QuestionKind, resumeSavedDraft: boolean) {
        setReplacingKind(null);
        setEditingClueId(null);
        setEditingPendingId(null);
        setEditingPendingKind(null);
        setCorrectionReference(null);
        setCorrectionError(null);
        setSavedPendingView(null);
        setReplacementNotice(null);
        setPanelNotice(null);
        setActiveQuestionRef(createQuestionReference());
        const saved = resumeSavedDraft && draftSlot.draft?.kind === kind
            ? draftSlot.draft
            : null;
        loadNewQuestion(kind, saved);
        setQuestionSession((session) => session + 1);
        if (kind === "radar") setCapturedLocation(null);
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
        if (draftSlot.draft) {
            setReplacingKind(kind);
            return;
        }
        openQuestion(kind, false);
    }

    function resumeDraft() {
        if (!draftSlot.draft) return;
        openQuestion(draftSlot.draft.kind, true);
    }

    function discardAndStart() {
        const kind = replacingKind ?? "radar";
        discardDraft(false);
        openQuestion(kind, false);
    }

    function crosshairPoint() {
        // Stop drag inertia before reading the map under the reticle so a late
        // move cannot change the confirmed point.
        mapRef.current?.stop();
        return reticleCenter
            ? readMapPoint(mapRef.current, reticleCenter)
            : readMapCenter(mapRef.current);
    }

    function confirmCrosshair() {
        const point = crosshairPoint();
        if (point) placeRadarPoint(point);
    }

    function confirmMatchingCrosshair() {
        const point = crosshairPoint();
        if (point) moveMatchingPoint(point);
    }

    function backToAsk() {
        patch({
            matchingCategory: null,
            thermometerPlacing: null,
            isPlacingMatching: false,
        });
        setPanelView("ask");
    }

    function changeThermometerTarget(value: string) {
        if (
            editingClue?.kind === "thermometer" ||
            editingPendingId !== null
        ) {
            patch({ thermometerTarget: value });
        } else if (activeWalk) {
            setActiveWalk({ ...activeWalk, target: value });
        } else {
            patch({ thermometerTarget: value });
        }
    }

    const draftBannerSummary = draftSummary(draftSlot.draft);
    const viewedPending = viewingPendingId === null
        ? null
        : pendingQuestions.find((question) => question.id === viewingPendingId) ?? null;
    // A pending question keeps its whole frozen configuration; draw it on the
    // map while its detail is open so the seeker can verify what was asked.
    const viewedPendingArea = viewedPending && playableArea
        ? questionArea(viewedPending.question, playableArea)
        : null;
    const showingPendingDetail =
        viewedPending !== null &&
        editingPendingId === null &&
        (panelView === "pending" ||
            (panelView !== null &&
                QUESTION_VIEWS.has(panelView) &&
                savedPendingView === viewedPending.id));
    const answerReview = answerReviewInput === null
        ? null
        : resolveAnswerReview(
            answerReviewInput,
            { pendingQuestions, clues, retiredQuestionRefs },
            archives
        );

    const newQuestion =
        panelView === "radar"
            ? radarQuestion
            : panelView === "matching"
                ? matching.question
                : panelView === "thermometer"
                    ? thermometer
                    : null;
    const canShareNewQuestion =
        panelView === "radar"
            ? radarQuestion !== null && !isPlacingRadar && radarOutcomes !== null
            : panelView === "matching"
                ? matching.question !== null &&
                  !isPlacingMatching &&
                  matchingOutcomes !== null
                : panelView === "thermometer"
                    ? canAnswerThermometer
                    : false;
    const newQuestionFinalized = newQuestion
        ? finalizeConfiguredQuestion(newQuestion, activeQuestionRef)
        : null;
    const correctionQuestion =
        panelView === "radar"
            ? radarQuestion !== null && !isPlacingRadar && radarOutcomes !== null
                ? radarQuestion
                : null
            : panelView === "matching"
                ? matching.question !== null &&
                  !isPlacingMatching &&
                  matchingOutcomes !== null
                    ? matching.question
                    : null
                : panelView === "thermometer"
                    ? canAnswerThermometer
                        ? thermometer
                        : null
                    : null;

    const pendingDetailProps = viewedPending
        ? {
              pending: viewedPending,
              onAnswer: (answer: QuestionAnswer) =>
                  answerPending(viewedPending.id, answer),
              onDiscard: () => discardPending(viewedPending.id),
              onClose: closePanel,
              onStartCorrection: () => startPendingCorrection(viewedPending),
              replacementNotice:
                  savedPendingView === viewedPending.id
                      ? replacementNotice
                      : null,
          }
        : null;

    const handoffConfig = showingPendingDetail && viewedPending
        ? {
              shareKey: viewedPending.id,
              shareLabel: "Share again",
              prepare: () => preparePendingShare(viewedPending.id),
              disabled: false,
          }
        : panelView !== null &&
              QUESTION_VIEWS.has(panelView) &&
              editingClueId === null &&
              editingPendingId === null &&
              newQuestion
            ? {
                  shareKey: activeQuestionRef,
                  shareLabel: "Share question",
                  prepare: () =>
                      prepareNewQuestionShare(panelView as QuestionKind, newQuestion),
                  disabled: !canShareNewQuestion || newQuestionFinalized === null,
              }
            : null;

    const panelMeta = panelView === null
        ? null
        : panelView === "answer-review"
            ? {
                kicker: "Answer link",
                title: answerReview?.status === "ready"
                    ? "Review answer"
                    : "Can’t record answer",
            }
            : showingPendingDetail && viewedPending
                ? {
                    kicker: "Awaiting answer",
                    title: pendingQuestionTitle(viewedPending.question),
                }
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
                                title: matching.isDistrict ? "District" : "Landmark",
                            }
                            : PANEL_TITLES[panelView];
    function fitRemainingArea() {
        const bounds = remainingBounds(searchArea);
        if (!bounds) return;
        // A fixed padding keeps disconnected regions fully visible; an empty
        // result has no bounds and is never fitted.
        mapRef.current?.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 0 });
    }

    const placement: PanelPlacement | null = crosshairMode
        ? panelView === "radar" && isPlacingRadar
            ? {
                  direction: "Move the map under the crosshair, then confirm.",
                  confirmLabel: "Confirm center",
                  confirmTestId: "radar-confirm-crosshair",
                  cancelTestId: "radar-cancel-pick",
                  onConfirm: confirmCrosshair,
                  onCancel: () => setRadarPointPlacement(false),
              }
            : panelView === "matching" && isPlacingMatching
                ? {
                      direction: "Move the map under the crosshair, then confirm.",
                      confirmLabel: "Confirm point",
                      confirmTestId: "matching-confirm-crosshair",
                      cancelTestId: "matching-cancel-pick",
                      onConfirm: confirmMatchingCrosshair,
                      onCancel: () => setMatchingPointPlacement(false),
                  }
                : panelView === "thermometer" && thermometerPlacing
                    ? {
                          direction: `Move the map under the crosshair, then confirm the ${thermometerPlacing}.`,
                          confirmLabel: thermometerPlacing === "start"
                              ? "Confirm start"
                              : "Confirm finish",
                          confirmTestId: "thermometer-confirm-crosshair",
                          cancelTestId: "thermometer-cancel-pick",
                          onConfirm: confirmThermometerCrosshair,
                          onCancel: () => setThermometerPointPlacement(null),
                      }
                    : null
        : null;

    return (
        <div className={styles.app}>
            <div
                className={isPlacingRadar || isPlacingMatching ? `${styles.mapWrapper} ${styles.placingRadar}` : styles.mapWrapper}
                data-landmark-layers={visibleLayers.join(" ")}
                data-clue-boundaries={clueBoundariesVisible && hasClueBoundaries ? "on" : "off"}
                data-thermometer-divider={panelView === "thermometer" && thermometerSideAreas ? "on" : "off"}
                data-active-walk={activeWalk ? "on" : "off"}
                data-inspected-clue={inspectedClueId ?? undefined}
                data-pending-question={
                    showingPendingDetail ? viewedPending?.question.kind : undefined
                }
                data-map-style={mapStyle}
                data-has-pending={pendingQuestions.length > 0 ? "true" : undefined}
            >
                <Map
                    {...viewState}
                    ref={mapRef}
                    onMove={(evt: ViewStateChangeEvent) =>
                        setViewState(evt.viewState)
                    }
                    mapboxAccessToken={MAPBOX_TOKEN}
                    style={{ width: "100%", height: "100%" }}
                    mapStyle={mapStyleUrl(mapStyle)}
                    onClick={handleMapClick}
                    maxPitch={0}
                >
                    <AreaOverlays
                        overlayVisible={overlayVisible}
                        hasActiveClues={hasActiveClues}
                        eliminatedArea={eliminatedArea}
                        searchArea={searchArea}
                        clueBoundariesVisible={clueBoundariesVisible}
                        recordedClueBoundaries={recordedClueBoundaries}
                        clueBoundaryCells={clueBoundaryCells}
                    />
                    <QuestionOverlays
                        panelView={showingPendingDetail ? "pending" : panelView}
                        radarPreview={radarPreview}
                        radarOutcomeArea={radarOutcomeArea}
                        matchingRegion={matching.selection?.area ?? null}
                        matchingOutcomeArea={matchingOutcomeArea}
                        pendingArea={viewedPendingArea}
                        inspectedClueArea={inspectedClueArea}
                        thermometerOutcomeArea={thermometerOutcomeArea}
                        thermometerSideAreas={thermometerSideAreas}
                        activeWalk={activeWalk}
                    />
                    <MapMarkers
                        radarCenter={crosshairMode && isPlacingRadar ? null : radarCenter}
                        radarPinRef={radarCenterPinRef}
                        clues={clues}
                        editingRadarId={editingRadarId}
                        thermometerStart={
                            crosshairMode && thermometerPlacing ? null : thermometerStartPoint
                        }
                        thermometerFinish={
                            crosshairMode && thermometerPlacing ? null : thermometerFinishPoint
                        }
                        landmarkGroups={layerGroups}
                        onSelectLandmark={selectLandmark}
                    />
                    <GeolocateControl
                        trackUserLocation={true}
                        positionOptions={{
                            enableHighAccuracy: true,
                        }}
                        onGeolocate={(event: GeolocationPosition) => {
                            const { longitude, latitude } = event.coords;
                            setCurrentLocation({ longitude, latitude });
                        }}
                        ref={geoControlRef}
                    />
                    <NavigationControl position="top-right" />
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
                    <IconButton
                        className={styles.settings}
                        aria-label="Map settings"
                        onClick={(event) =>
                            setSettingsAnchorEl(
                                settingsOpen ? null : event.currentTarget
                            )
                        }
                    >
                        <Settings />
                    </IconButton>
                </Map>
                {isPlacingRadar && crosshairMode && (
                    <MapCrosshair center={reticleCenter} />
                )}
                {thermometerPlacing && crosshairMode && (
                    <MapCrosshair testId="thermometer-crosshair" center={reticleCenter} />
                )}
                {isPlacingMatching && crosshairMode && (
                    <MapCrosshair center={reticleCenter} />
                )}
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
                        onBack={
                            QUESTION_VIEWS.has(panelView) &&
                            editingPendingId === null &&
                            !showingPendingDetail
                                ? backToAsk
                                : undefined
                        }
                        onClose={closePanel}
                        placement={placement}
                    >
                        {panelNotice && (
                            <p
                                className={panelStyles.conflict}
                                role="status"
                                data-testid="panel-notice"
                            >
                                {panelNotice}
                            </p>
                        )}
                        {showingPendingDetail && pendingDetailProps ? (
                            <PendingQuestionPanel {...pendingDetailProps} />
                        ) : (
                            <>
                                {panelView === "ask" && (
                                    <AskPanel
                                        onPick={pickQuestion}
                                        draft={draftBannerSummary}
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
                                        onRadarRadiusChange={(value) => patch({ radarRadius: value })}
                                        canUseLocation={capturedLocation !== null}
                                        onUseLocation={() => {
                                            if (capturedLocation) {
                                                patch({
                                                    radarCenter: { ...capturedLocation },
                                                    isPlacingRadar: false,
                                                });
                                            }
                                        }}
                                        onRadarPlacementChange={setRadarPointPlacement}
                                        onClose={closePanel}
                                        onSaveRadar={saveRadar}
                                        onSetAsideRadar={setAsideRadar}
                                        onDiscardDraft={() => discardDraft(true)}
                                        correctingPending={
                                            editingPendingId !== null &&
                                            editingPendingKind === "radar"
                                        }
                                        replaceError={
                                            editingPendingId !== null &&
                                            editingPendingKind === "radar"
                                                ? correctionError
                                                : null
                                        }
                                        onReplacePending={() =>
                                            replacePendingFromForm("radar", correctionQuestion)
                                        }
                                        onCancelCorrection={cancelPendingCorrection}
                                        onCancelEdit={cancelClueEdit}
                                        editedRadar={editingRadarId === null ? null : editingClue as Extract<Clue, { kind: "radar" }>}
                                        onEditClue={editClue}
                                        onUpdateClue={updateClue}
                                        onRemoveClue={removeClue}
                                        isPlacingRadar={isPlacingRadar}
                                        locationStatus={locationStatus}
                                        crosshairMode={crosshairMode}
                                        onConfirmCrosshair={confirmCrosshair}
                                        preview={radarOutcomes}
                                        previewAnswer={radarPreviewAnswer}
                                        onPreviewAnswerChange={(answer) =>
                                            patch({ radarPreviewAnswer: answer })}
                                    />
                                )}
                                {panelView === "matching" && (
                                    <MatchingPanel
                                        category={matchingCategory}
                                        onCategoryChange={chooseMatchingCategory}
                                        selection={matching.selection}
                                        anchor={matchingAnchor}
                                        isOverridden={matching.isOverridden}
                                        onUseNearest={() => patch({ matchingChosenKey: null })}
                                        locationStatus={matchingLocationStatus}
                                        isPlacing={isPlacingMatching}
                                        onPlacementChange={setMatchingPointPlacement}
                                        crosshairMode={crosshairMode}
                                        onConfirmCrosshair={confirmMatchingCrosshair}
                                        preview={matchingOutcomes}
                                        previewAnswer={matchingPreviewAnswer}
                                        onPreviewAnswerChange={(answer) =>
                                            patch({ matchingPreviewAnswer: answer })}
                                        onSave={saveMatching}
                                        onSetAside={setAsideMatching}
                                        onDiscardDraft={() => discardDraft(true)}
                                        correctingPending={
                                            editingPendingId !== null &&
                                            editingPendingKind === "matching"
                                        }
                                        replaceError={
                                            editingPendingId !== null &&
                                            editingPendingKind === "matching"
                                                ? correctionError
                                                : null
                                        }
                                        onReplacePending={() =>
                                            replacePendingFromForm("matching", correctionQuestion)
                                        }
                                        onCancelCorrection={cancelPendingCorrection}
                                        editing={editingClue?.kind === "matching"}
                                        canSaveEdits={
                                            matching.selection !== null &&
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
                                        onTargetChange={changeThermometerTarget}
                                        placing={thermometerPlacing}
                                        onPlace={setThermometerPointPlacement}
                                        onConfirmCrosshair={confirmThermometerCrosshair}
                                        crosshairMode={crosshairMode}
                                        locationStatus={thermometerLocationStatus}
                                        distanceMiles={thermometerMiles}
                                        targetMiles={thermometerTargetMiles}
                                        error={thermometerPanelError}
                                        preview={thermometerOutcomes}
                                        previewAnswer={thermometerPreviewAnswer}
                                        onPreviewAnswerChange={(answer) =>
                                            patch({ thermometerPreviewAnswer: answer })}
                                        liveWalk={
                                            activeWalk !== null &&
                                            editingClueId === null &&
                                            editingPendingId === null
                                        }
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
                                        onDiscard={() => discardDraft(true)}
                                        correctingPending={
                                            editingPendingId !== null &&
                                            editingPendingKind === "thermometer"
                                        }
                                        replaceError={
                                            editingPendingId !== null &&
                                            editingPendingKind === "thermometer"
                                                ? correctionError
                                                : null
                                        }
                                        onReplacePending={() =>
                                            replacePendingFromForm("thermometer", correctionQuestion)
                                        }
                                        onCancelCorrection={cancelPendingCorrection}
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
                                        onStartCorrection={() =>
                                            startPendingCorrection(viewedPending)
                                        }
                                        replacementNotice={
                                            savedPendingView === viewedPending.id
                                                ? replacementNotice
                                                : null
                                        }
                                    />
                                )}
                                {panelView === "answer-review" && answerReview && (
                                    <AnswerReviewPanel
                                        resolution={answerReview}
                                        onRecord={recordReviewedAnswer}
                                        onDismiss={dismissAnswerReview}
                                        onEditClue={(clue) => {
                                            clearAnswerRouteFragment();
                                            setAnswerReviewInput(null);
                                            setAnswerReviewRecordError(null);
                                            editClue(clue);
                                        }}
                                        recordError={answerReviewRecordError}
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
                            </>
                        )}
                        {handoffConfig && (
                            <TextHandoff
                                key={handoffConfig.shareKey}
                                shareKey={handoffConfig.shareKey}
                                shareLabel={handoffConfig.shareLabel}
                                prepare={handoffConfig.prepare}
                                disabled={handoffConfig.disabled}
                            />
                        )}
                    </SeekerPanel>
                )}
                <SettingsPanel
                    anchorEl={settingsAnchorEl}
                    onClose={() => setSettingsAnchorEl(null)}
                    isDarkMode={isDarkMode}
                    onToggleDarkMode={toggleDarkMode}
                    mapStyle={mapStyle}
                    onMapStyleChange={setMapStyle}
                    archives={archives}
                    viewedArchiveId={viewedArchiveId}
                    onToggleArchive={(id) => setViewedArchiveId((current) =>
                        current === id ? null : id
                    )}
                    onRestoreArchive={restoreArchive}
                    onDeleteArchive={removeArchive}
                    onStartNewGame={startNewGame}
                    clearDataOpen={clearDataOpen}
                    onRequestClearData={() => setClearDataOpen(true)}
                    onCancelClearData={() => setClearDataOpen(false)}
                    onConfirmClearData={confirmClearLocalData}
                />
            </div>
        </div>
    );
}

export default App;
