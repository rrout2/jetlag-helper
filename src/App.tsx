import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./App.module.css";
import mapControls from "./components/SeekerMap/MapControls.module.css";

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
    isFutureSaveVersion,
    loadDisplayPreferences,
    loadSavedGameRecord,
    loadSavedState,
    savedStateForGame,
    type SavedState,
} from "./utils/saveState";
import { loadAskHintDismissed, saveAskHintDismissed } from "./utils/uiPreferences";
import { DEFAULT_MAP_STYLE, mapStyleUrl, type MapStyleId } from "./utils/mapStyles";
import { deriveGameAreas, remainingBounds } from "./utils/gameAreas";
import {
    questionArea,
    type Clue,
    type CluePoint,
} from "./utils/clues";
import { buildClueBoundaries } from "./utils/clueBoundaries";
import {
    loadQuestionDraft,
    type QuestionDraft,
} from "./utils/questionDraft";
import { draftSummary } from "./utils/questionDraftPlan";
import type { QuestionKind } from "./utils/questionLabels";
import { landmarkSourceKey } from "./utils/landmarkMatching";
import { districtCandidate } from "./utils/districtMatching";
import {
    previewQuestionOutcomes,
    type ConfiguredQuestion,
    type QuestionAnswer,
} from "./utils/questionOutcome";
import {
    addPendingQuestion,
    answerPendingQuestion,
    findPendingQuestion,
    finalizeConfiguredQuestion,
    pendingFinalizedQuestion,
    replacePendingQuestion,
    type PendingQuestion,
} from "./utils/pendingQuestions";
import {
    createQuestionReference,
    type FinalizedQuestion,
} from "./utils/shareLinks";
import { buildQuestionMessage } from "./utils/shareMessages";
import type { HandoffFallbackReason } from "./utils/textHandoff";
import {
    isAnswerLinkHash,
    resolveAnswerReview,
} from "./utils/answerReview";
import {
    readMapCenter,
    readMapPoint,
    useCrosshairPlacement,
    useFloatingCloseGeometry,
    useLiveLocation,
    useOpeningLocation,
} from "./utils/pointPlacement";
import { sameActiveWalk, walkWithLocation } from "./utils/liveWalk";
import { revealOffset } from "./utils/mapViewport";
import { applyQuestionEdit } from "./utils/clueEdits";

import { useMapData } from "./hooks/useMapData";
import { useMapLayers } from "./hooks/useMapLayers";
import { useQuestionForms } from "./hooks/useQuestionForms";
import { useDraftSlot } from "./hooks/useDraftSlot";
import { useActiveWalk } from "./hooks/useActiveWalk";
import { useMatchingSelection } from "./hooks/useMatchingSelection";
import { useSeekerExchange } from "./hooks/useSeekerExchange";
import { useSeekerPersistence } from "./hooks/useSeekerPersistence";
import { useQuestionDraftSync } from "./hooks/useQuestionDraftSync";
import { useRadarQuestionPlan } from "./hooks/useRadarQuestionPlan";
import { useThermometerQuestionPlan } from "./hooks/useThermometerQuestionPlan";
import { usePlacementReticle } from "./hooks/usePlacementReticle";
import { useAnswerOutcome } from "./hooks/useAnswerOutcome";
import { useClueEditor } from "./hooks/useClueEditor";
import { useThermometerWalk } from "./hooks/useThermometerWalk";
import { useSeekerArchives } from "./hooks/useSeekerArchives";
import { resolveExchangeQuestions } from "./utils/seekerExchange";
import {
    correctionPanelProps,
    isQuestionPanelView,
    floatingControl,
    seekerPanelMeta,
    type PanelView,
} from "./utils/seekerPanelPresentation";

import AnswerSummary from "./components/AnswerSummary/AnswerSummary";
import CluePanel from "./components/CluePanel/CluePanel";
import AnswerReviewPanel from "./components/SeekerPanel/AnswerReviewPanel";
import { useTextHandoff } from "./components/TextHandoff/useTextHandoff";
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
    /** Seeker persistence registers a flush for same-tab Hider route changes. */
    registerPersistenceFlush?: (flush: (() => void) | null) => void;
};

/**
 * The map-first seeker app. This component composes the map, the question
 * forms, the clue log and settings; the deduction, persistence and reset rules
 * live in their own modules and hooks so they can be exercised directly.
 */
function App({ toggleDarkMode, registerPersistenceFlush }: AppProps) {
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
    const [overlayVisible, setOverlayVisible] = useState(true);
    const [clueBoundariesVisible, setClueBoundariesVisible] = useState(true);
    const [mapStyle, setMapStyle] = useState<MapStyleId>(DEFAULT_MAP_STYLE);
    const [pendingPreviewAnswer, setPendingPreviewAnswer] =
        useState<QuestionAnswer | null>(null);
    const [handoffFallback, setHandoffFallback] =
        useState<HandoffFallbackReason | null>(null);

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
    const crosshairMode = useCrosshairPlacement();
    const placementActive = isPlacingRadar || isPlacingMatching ||
        thermometerPlacing !== null;

    // Awaiting questions, the one focused exchange surface and any answer-link
    // review live together in the Seeker exchange boundary.
    const exchange = useSeekerExchange();
    const {
        pendingQuestions,
        retiredQuestionRefs,
        activeQuestionRef,
        correction,
        pendingDetail,
        reviewInput: answerReviewInput,
        reviewError: answerReviewRecordError,
        panelNotice,
        updatePending,
        setPendingAndRetired,
        restoreQueue,
        restorePending,
        showSavedPending,
        openPendingDetail,
        clearPendingDetail,
        startCorrection,
        setCorrectionError,
        finishCorrection,
        showReplacement,
        beginNextQuestion,
        openReview,
        setReviewError,
        dismissReview,
        completeReview,
        answerPendingState,
        discardPending: discardPendingState,
        clearFocusAndNotices,
        setPanelNotice,
        resetTransient: resetExchangeTransient,
        resetForNewGame,
    } = exchange;
    const editingPendingId = correction?.targetId ?? null;
    const viewingPendingId = pendingDetail?.id ?? null;
    const [needsNewerVersion, setNeedsNewerVersion] = useState(false);
    const [gameLoaded, setGameLoaded] = useState(false);

    useEffect(() => {
        setPendingPreviewAnswer(null);
    }, [viewingPendingId, panelView]);

    const reticleCenter = usePlacementReticle({
        active: placementActive && crosshairMode,
        panelRef: cluePanelRef,
        refreshKey: `${panelView}:${pendingQuestions.length}`,
    });

    const { playableArea, supDistrictData } = useMapData();
    const {
        inspectedClueId,
        setInspectedClueId,
        editingClueId,
        editingClue,
        editingRadarId,
        inspectedClueArea,
        previewClues,
        updateClue,
        pendingRemoveClue,
        requestRemoveClue,
        cancelRemoveClue,
        confirmRemoveClue,
        resetClueEditFields,
        clearEditingClue,
        finishClueEdit,
        cancelClueEdit,
        editClue,
        inspectClueFromMap,
    } = useClueEditor({
        clues,
        playableArea,
        setClues,
        resetAll,
        loadClue,
        setPanelView,
        setReplacingKind,
        clearFocusAndNotices,
        clearPendingDetail,
    });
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

    const recordedClueBoundaries = useMemo(
        () => playableArea ? buildClueBoundaries(clues, playableArea) : null,
        [clues, playableArea]
    );
    const hasClueBoundaries = clueBoundaryCells.length > 0 ||
        (recordedClueBoundaries?.features.length ?? 0) > 0;

    const {
        answerSummary,
        recordNewAnswer,
        showRecordedAnswer,
        undoAnswer,
        resetAnswer,
    } = useAnswerOutcome({
        clues,
        setClues,
        playableArea,
        restorePending,
    });

    const {
        radiusMiles: radarRadiusMiles,
        preview: radarPreview,
        question: radarQuestion,
        outcomes: radarOutcomes,
        outcomeArea: radarOutcomeArea,
    } = useRadarQuestionPlan({
        center: radarCenter,
        radius: radarRadius,
        previewAnswer: radarPreviewAnswer,
        previewClues,
        playableArea,
        panelView,
    });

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
    const matchingOutcomeArea =
        panelView === "matching" &&
        matchingOutcomes &&
        matchingPreviewAnswer !== null
            ? matchingOutcomes[matchingPreviewAnswer].area
            : null;

    const editingThermometer = editingClue?.kind === "thermometer" ? editingClue : null;
    const {
        startPoint: thermometerStartPoint,
        finishPoint: thermometerFinishPoint,
        targetValue: thermometerTargetValue,
        targetMiles: thermometerTargetMiles,
        miles: thermometerMiles,
        coincident: thermometerCoincident,
        sideAreas: thermometerSideAreas,
        question: thermometer,
        outcomes: thermometerOutcomes,
        outcomeArea: thermometerOutcomeArea,
        panelError: thermometerPanelError,
        canStartWalk,
        canConfirmWalkFinish,
        canAnswer: canAnswerThermometer,
    } = useThermometerQuestionPlan({
        start: thermometerStart,
        finish: thermometerFinish,
        target: thermometerTarget,
        error: thermometerError,
        placing: thermometerPlacing !== null,
        previewAnswer: thermometerPreviewAnswer,
        activeWalk,
        editingClueId,
        editingPendingId,
        editingThermometer,
        previewClues,
        playableArea,
        panelView,
    });
    // A live walk reacquires location whenever it is active, including after a
    // reload, and keeps tracking while other panels are in use.
    const { point: walkLocation, status: walkLocationStatus } =
        useLiveLocation(activeWalk !== null);
    const trackedWalkLocation = walkLocation ?? currentLocation;

    const {
        startThermometerWalk,
        confirmThermometerFinish,
        adjustThermometerFinish,
        cancelThermometerWalk,
        placeThermometerEndpoint,
        confirmThermometerCrosshair,
        changeThermometerTarget,
        liveWalkProgress,
        liveWalkFraction,
        liveWalkReachedTarget,
    } = useThermometerWalk({
        activeWalk,
        setActiveWalk,
        start: thermometerStart,
        finish: thermometerFinish,
        target: thermometerTarget,
        placing: thermometerPlacing,
        editingClue,
        editingPendingId,
        canStartWalk,
        canConfirmWalkFinish,
        targetMiles: thermometerTargetMiles,
        trackedWalkLocation,
        clearDraft: draftSlot.clear,
        resetThermometer,
        patch,
        crosshairPoint,
    });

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

    useQuestionDraftSync({
        panelView,
        editing: editingClueId !== null || editingPendingId !== null,
        hasActiveWalk: activeWalk !== null,
        sync: draftSlot.sync,
        radarCenter,
        radarRadius,
        thermometerStart,
        thermometerFinish,
        thermometerTarget,
        matchingCategory,
        matchingAnchor,
        matchingSelection: matching.selection,
    });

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
        if (preferences) {
            setLandmarkLayers(normalizeLandmarkLayers(preferences.landmarkLayers));
            setClueBoundariesVisible(preferences.clueBoundariesVisible);
            setOverlayVisible(preferences.overlayVisible);
            setViewState(preferences.viewState);
            setMapStyle(preferences.mapStyle);
        }
        if (saved) {
            applySavedGame(saved);
        } else {
            const version = loadSavedGameRecord()?.version;
            if (isFutureSaveVersion(version)) {
                setNeedsNewerVersion(true);
            }
        }
        setGameLoaded(true);
    }, []);

    useEffect(() => {
        // Activate as soon as the control is loaded
        geoControlRef.current?.trigger();
    }, [geoControlRef.current]);

    const gameState = useMemo(
        () => savedStateForGame({
            clues,
            pendingQuestions,
            retiredQuestionRefs,
        }),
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
    const { commitGame, suspendSaves } = useSeekerPersistence(
        gameState,
        preferences,
        registerPersistenceFlush
    );
    const {
        archives,
        viewedArchiveId,
        toggleArchive,
        startNewGame,
        restoreArchive,
        pendingDeleteArchive,
        requestRemoveArchive,
        cancelRemoveArchive,
        confirmRemoveArchive,
        clearDataOpen,
        setClearDataOpen,
        confirmClearLocalData,
    } = useSeekerArchives({
        gameState,
        remainingFraction: gameAreas?.archivedRemainingFraction ?? null,
        applyRestoredGame: (restored) => {
            applySavedGame(restored);
            resetTransientQuestionState();
            draftSlot.reload();
            adoptActiveWalk();
        },
        resetForNewGame: resetGameplay,
        suspendSaves,
    });

    /** Persist the next game snapshot synchronously before exposing its UI. */
    function persistGameSnapshot(
        nextClues: Clue[],
        nextPending: PendingQuestion[],
        nextRetired: string[] = retiredQuestionRefs
    ): boolean {
        return commitGame(savedStateForGame({
            clues: nextClues,
            pendingQuestions: nextPending,
            retiredQuestionRefs: nextRetired,
        }));
    }

    /**
     * Save the active game synchronously before a question link can leave the
     * device. Ask and an already-awaiting question share this exposure gate so
     * neither can copy or hand off a link that is only in memory.
     */
    function commitQuestionShare(
        finalized: FinalizedQuestion,
        nextClues: Clue[],
        nextPending: PendingQuestion[],
        nextRetired: string[] = retiredQuestionRefs
    ): string {
        if (!persistGameSnapshot(nextClues, nextPending, nextRetired)) {
            throw new Error(STORAGE_FAILURE_MESSAGE);
        }
        return buildQuestionMessage(finalized);
    }

    /**
     * One reset policy for a finished new question: its form fields clear and
     * only the question type that owned the draft slot clears it. A live walk
     * lives outside the slot, so seating it aside or sharing keeps a separate
     * draft intact.
     */
    function finishQuestionForms(kind: QuestionKind) {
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
        if (activeWalk === null) draftSlot.clear();
        setActiveWalk(null);
        resetThermometer();
        patch({ matchingCategory: null });
    }

    function recordNewQuestion(
        kind: QuestionKind,
        question: ConfiguredQuestion,
        answer: QuestionAnswer
    ): boolean {
        if (!recordNewAnswer(question, answer)) return false;
        finishQuestionForms(kind);
        setPanelView(null);
        return true;
    }

    function setAsideNewQuestion(kind: QuestionKind, question: ConfiguredQuestion) {
        updatePending((current) => addPendingQuestion(current, question));
        finishQuestionForms(kind);
        beginNextQuestion();
        setPanelView(null);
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
        if (retiredQuestionRefs.includes(id) || clues.some((clue) => clue.reference === id)) {
            throw new Error("This question link is no longer active. Start a new question.");
        }
        const existing = findPendingQuestion(pendingQuestions, id);
        const nextPending = existing
            ? pendingQuestions
            : addPendingQuestion(pendingQuestions, question, { id });
        const saved = findPendingQuestion(nextPending, id);
        const finalized = saved ? pendingFinalizedQuestion(saved) : null;
        if (!saved || !finalized) {
            throw new Error("Couldn’t prepare the question link. Nothing was shared.");
        }
        const message = commitQuestionShare(finalized, clues, nextPending);
        if (!existing) updatePending(() => nextPending);
        finishQuestionForms(kind);
        showSavedPending(id, null);
        return message;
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
        return commitQuestionShare(finalized, clues, pendingQuestions);
    }

    function startPendingCorrection(pending: PendingQuestion) {
        if (!findPendingQuestion(pendingQuestions, pending.id)) return;
        setPendingPreviewAnswer(null);
        clearEditingClue();
        startCorrection(pending.id, pending.question.kind, createQuestionReference());
        setReplacingKind(null);
        loadPendingQuestion(pending.question);
        setPanelView(pending.question.kind);
    }

    function cancelPendingCorrection() {
        const originalId = editingPendingId;
        const restored =
            originalId && findPendingQuestion(pendingQuestions, originalId)
                ? originalId
                : null;
        finishCorrection(restored);
        resetAll();
        if (restored !== null) {
            if (!isQuestionPanelView(panelView)) {
                setPanelView("pending");
            }
            return;
        }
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
                editClue(answeredClue);
                setPanelNotice(
                    "This question was already answered. The recorded clue was kept; correct it with the clue editor."
                );
                return;
            }
        }
        const newRef = correction?.nextReference ?? createQuestionReference();
        if (
            newRef === oldId ||
            findPendingQuestion(pendingQuestions, newRef) ||
            retiredQuestionRefs.includes(newRef) ||
            clues.some((clue) => clue.reference === newRef)
        ) {
            setCorrectionError("This question link is already in use. Cancel and reopen the editor.");
            return;
        }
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
        setPendingAndRetired(nextPending, nextRetired);
        resetAll();
        showReplacement(newRef, REPLACEMENT_REMINDER);
        setPanelView(kind);
    }

    const openAnswerRouteRef = useRef<(input: string) => void>(() => {});
    openAnswerRouteRef.current = (input: string) => {
        openReview(input);
        setPanelView("answer-review");
        setReplacingKind(null);
        setInspectedClueId(null);
        if (editingClueId !== null) resetClueEditFields();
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
        dismissReview();
        if (editingPendingId !== null) {
            setPanelView(correction?.questionKind ?? "pending");
            return;
        }
        setPanelView(null);
    }

    function recordReviewedAnswer() {
        if (answerReviewInput === null) return;
        if (!playableArea) {
            setReviewError("The map isn’t ready yet. Nothing was recorded.");
            return;
        }
        const current = resolveAnswerReview(
            answerReviewInput,
            { pendingQuestions, clues, retiredQuestionRefs }
        );
        if (current.status !== "ready") {
            setReviewError(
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
            setReviewError(
                "This question is no longer awaiting an answer. Nothing was recorded."
            );
            return;
        }
        if (!persistGameSnapshot(result.clues, result.pending)) {
            setReviewError(
                "Couldn’t save the recorded answer. Nothing was changed."
            );
            return;
        }
        clearAnswerRouteFragment();
        setPendingAndRetired(result.pending);
        showRecordedAnswer(result.clues, result.record, current.pending);
        completeReview(current.pending.id);
        // A correction remains open (including its Matching category layer):
        // recording another reply or the original's reply must not discard it.
        if (editingPendingId === null) patch({ matchingCategory: null });
        if (editingPendingId !== null) {
            setPanelView(correction?.questionKind ?? "pending");
        } else {
            setPanelView(null);
        }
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
        recordNewQuestion("radar", radarQuestion, answer);
    }

    /** Freeze the configured Radar question without recording an answer. */
    function setAsideRadar() {
        if (!radarQuestion) return;
        setAsideNewQuestion("radar", radarQuestion);
    }

    function openPending(id: string) {
        if (!pendingQuestions.some((question) => question.id === id)) return;
        setPendingPreviewAnswer(null);
        openPendingDetail(id);
        patch({ matchingCategory: null });
        setPanelView("pending");
    }

    function discardPending(id: string) {
        setPendingPreviewAnswer(null);
        const clearedFocus = discardPendingState(id);
        if (clearedFocus === "correction") resetAll();
        else if (clearedFocus === "detail") setPanelView(null);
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
        setPendingPreviewAnswer(null);
        answerPendingState(id, result.pending);
        showRecordedAnswer(result.clues, result.record, answered);
        patch({ matchingCategory: null });
        setPanelView(null);
    }

    function saveMatching(answer: Clue["answer"]) {
        if (!matching.question || isPlacingMatching) return;
        // The answer goes through the same preview deduction the map uses, so
        // the recorded territory cannot drift from the shown region.
        recordNewQuestion("matching", matching.question, answer);
    }

    /** Freeze the proposed landmark or district without recording a reply. */
    function setAsideMatching() {
        const question = matching.question;
        if (!question) return;
        setAsideNewQuestion("matching", question);
    }

    function saveMatchingEdits() {
        if (editingClue?.kind !== "matching" || !matching.question) return;
        finishClueEdit(applyQuestionEdit(editingClue, matching.question));
    }

    function saveThermometerEdits() {
        if (editingClue?.kind !== "thermometer" || !thermometer) return;
        finishClueEdit(applyQuestionEdit(editingClue, thermometer));
    }

    function saveThermometer(answer: QuestionAnswer) {
        if (!thermometer || !canAnswerThermometer) return;
        // Hotter keeps the finish side, Colder excludes it. The shared record
        // seam produces the same deduction the preview showed.
        recordNewQuestion("thermometer", thermometer, answer);
    }

    /** Freeze a confirmed walk as awaiting answer, then clear its live state. */
    function setAsideThermometer() {
        if (!thermometer || !canAnswerThermometer) return;
        setAsideNewQuestion("thermometer", thermometer);
    }

    /**
     * Discard the saved draft and every borrowed question field. Closing the
     * panel is the only difference between the Ask banner and a question panel.
     */
    function discardDraft(closePanelAfter: boolean) {
        draftSlot.clear();
        setReplacingKind(null);
        setCapturedLocation(null);
        beginNextQuestion();
        resetAll();
        if (closePanelAfter) setPanelView(null);
    }

    function moveMatchingPoint(point: CluePoint) {
        // An intentional move recalculates the proposal; a marker override
        // belongs to the old point and must not silently label the new one.
        patch({
            matchingAnchor: point,
            matchingChosenKey: null,
            matchingPreviewAnswer: null,
            isPlacingMatching: false,
        });
    }

    function chooseMatchingCategory(category: MapStatusType) {
        patch({
            matchingCategory: isLandmarkLayer(category) ? category : null,
            matchingChosenKey: null,
            matchingPreviewAnswer: null,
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
            matchingPreviewAnswer: null,
            isPlacingMatching: false,
        }));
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
        if (panelView === null || panelView === "clues" || panelView === "settings") {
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
                matchingPreviewAnswer: null,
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
        restoreQueue(
            saved.pendingQuestions ?? [],
            saved.retiredQuestionRefs ?? []
        );
    }

    /** Leave every question surface without touching the active game. */
    function resetTransientQuestionState() {
        resetAll();
        clearEditingClue();
        if (answerReviewInput !== null) clearAnswerRouteFragment();
        resetExchangeTransient();
        setPanelView(null);
        setReplacingKind(null);
        setCapturedLocation(null);
        resetAnswer();
    }

    function resetGameplay() {
        draftSlot.clear();
        setActiveWalk(null);
        setClues([]);
        setNeedsNewerVersion(false);
        resetForNewGame();
        resetTransientQuestionState();
    }

    function closePanel() {
        // The shell close leaves the workspace: it drops an answer-review route
        // first, then abandons a borrowed clue/pending edit without touching the
        // independent draft slot or live walk. The review panel's own Dismiss
        // returns to its suspended correction instead of closing the workspace.
        if (panelView === "answer-review") {
            clearAnswerRouteFragment();
            dismissReview();
        }
        if (editingClueId !== null) {
            resetClueEditFields();
            setInspectedClueId(null);
            clearPendingDetail();
            setPanelView(null);
            return;
        }
        if (editingPendingId !== null) {
            clearFocusAndNotices();
            resetAll();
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
        setReplacingKind(null);
        setInspectedClueId(null);
        clearFocusAndNotices();
        // Closing exits the question, so a temporary question layer is dismissed.
        patch({ matchingCategory: null });
        setPanelView(null);
    }

    function openNav(view: "clues" | "ask" | "settings") {
        if (panelView === view) {
            closePanel();
            return;
        }
        // Navigation preserves the saved draft. Leaving an editor abandons
        // the correction, and Ask or Settings restores the chosen layers.
        if (editingClueId !== null) resetClueEditFields();
        if (editingPendingId !== null) resetAll();
        if (panelView === "answer-review") {
            clearAnswerRouteFragment();
            dismissReview();
        }
        resetPlacement();
        setReplacingKind(null);
        if (view !== "clues") setInspectedClueId(null);
        clearFocusAndNotices();
        if (view !== "clues") patch({ matchingCategory: null });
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
        clearEditingClue();
        beginNextQuestion();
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
        (panelView === "pending" ||
            (isQuestionPanelView(panelView) &&
                pendingDetail?.placement === "saved"));
    // On phones the idle map dock steps aside while a question or answer
    // surface owns the floating interaction area.
    const geometrySafe = useFloatingCloseGeometry(panelView === "ask");
    const keyControl = floatingControl({ panelView, geometrySafe, placementActive, showingPendingDetail: showingPendingDetail || handoffFallback !== null });
    const previousPanelView = useRef<typeof panelView>(panelView);
    const closeInvoker = useRef<"floating" | "header">("header");
    const panelOpener = useRef<HTMLElement | null>(null);
    useEffect(() => {
        if (previousPanelView.current !== null && panelView === null) {
            const floatingAsk = document.querySelector<HTMLButtonElement>('[data-testid="nav-ask"]');
            const opener = panelOpener.current;
            const target = closeInvoker.current === "floating"
                ? floatingAsk
                : opener?.isConnected && opener.getClientRects().length > 0
                    ? opener
                    : opener?.dataset.testid === "nav-ask"
                        ? floatingAsk
                        : document.querySelector<HTMLButtonElement>('button[aria-label="Map settings"]');
            target?.focus();
            panelOpener.current = null;
        }
        previousPanelView.current = panelView;
    }, [panelView]);
    const askingSurface =
        panelView === "ask" ||
        isQuestionPanelView(panelView) ||
        panelView === "pending" ||
        panelView === "answer-review" ||
        showingPendingDetail;
    const answerReview = useMemo(
        () => answerReviewInput === null
            ? null
            : resolveAnswerReview(
                answerReviewInput,
                { pendingQuestions, clues, retiredQuestionRefs }
            ),
        [answerReviewInput, pendingQuestions, clues, retiredQuestionRefs]
    );
    const answerReviewOutcome = useMemo(() => {
        if (!playableArea || answerReview?.status !== "ready") return null;
        return previewQuestionOutcomes(
            answerReview.pending.question,
            clues,
            playableArea
        )[answerReview.answer];
    }, [answerReview, clues, playableArea]);
    const pendingPreviewOutcome = useMemo(() => {
        if (
            !playableArea ||
            !showingPendingDetail ||
            !viewedPending ||
            pendingPreviewAnswer === null
        ) return null;
        return previewQuestionOutcomes(
            viewedPending.question,
            clues,
            playableArea
        )[pendingPreviewAnswer];
    }, [
        playableArea,
        showingPendingDetail,
        viewedPending,
        pendingPreviewAnswer,
        clues,
    ]);
    const answerPreview = panelView === "answer-review" &&
            answerReview?.status === "ready"
        ? {
              source: "review" as const,
              answer: answerReview.answer,
              outcome: answerReviewOutcome,
          }
        : showingPendingDetail &&
              panelView === "pending" &&
              pendingPreviewAnswer !== null
            ? {
                  source: "pending" as const,
                  answer: pendingPreviewAnswer,
                  outcome: pendingPreviewOutcome,
              }
            : null;

    const { panelQuestion: newQuestion, readyQuestion } =
        resolveExchangeQuestions({
            panelView,
            radarQuestion,
            radarReady:
                radarQuestion !== null && !isPlacingRadar && radarOutcomes !== null,
            matchingQuestion: matching.question,
            matchingReady:
                matching.question !== null &&
                !isPlacingMatching &&
                matchingOutcomes !== null,
            thermometer,
            thermometerReady: canAnswerThermometer,
        });
    const newQuestionFinalized = readyQuestion
        ? finalizeConfiguredQuestion(readyQuestion, activeQuestionRef)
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
                  pendingDetail?.placement === "saved"
                      ? pendingDetail.replacementNotice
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
        : isQuestionPanelView(panelView) &&
              editingClueId === null &&
              editingPendingId === null &&
              newQuestion
            ? {
                  shareKey: activeQuestionRef,
                  shareLabel: "Share question",
                  prepare: () => prepareNewQuestionShare(panelView, newQuestion),
                  disabled: newQuestionFinalized === null,
              }
            : null;

    const handoff = useTextHandoff(handoffConfig, {
        onFallbackChange: setHandoffFallback,
    });

    const panelMeta = seekerPanelMeta({
        panelView,
        answerReviewReady: answerReview?.status === "ready",
        showingPendingDetail,
        viewedPending,
        pendingCount: pendingQuestions.length,
        clueCount: clues.length,
        matchingIsDistrict: matching.isDistrict,
    });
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

    const confirmationOpen = clearDataOpen ||
        pendingDeleteArchive !== null ||
        pendingRemoveClue !== null;

    return (
        <div className={styles.app}>
            <div
                className={isPlacingRadar || isPlacingMatching
                    ? `${styles.mapWrapper} ${mapControls.mapWrapper} ${styles.placingRadar}`
                    : `${styles.mapWrapper} ${mapControls.mapWrapper}`}
                onKeyDown={(event) => {
                    if (event.key === "Escape" && !event.defaultPrevented &&
                        panelView === "settings" && !confirmationOpen) {
                        event.preventDefault();
                        closeInvoker.current = "header";
                        closePanel();
                    }
                }}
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
                data-answer-preview={answerPreview ? answerPreview.answer : undefined}
                data-answer-preview-source={answerPreview?.source}
                data-answer-preview-conflict={
                    answerPreview?.outcome?.conflict ? "true" : undefined
                }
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
                        answerPreviewArea={answerPreview?.outcome?.area ?? null}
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
                        data-testid="nav-settings"
                        aria-expanded={panelView === "settings"}
                        aria-controls={panelView === "settings" ? "seeker-panel" : undefined}
                        onClick={(event) => {
                            closeInvoker.current = "header";
                            if (panelView !== "settings") panelOpener.current = event.currentTarget;
                            openNav("settings");
                        }}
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
                <div
                    className={styles.mapDock}
                    data-asking={askingSurface ? "true" : "false"}
                >
                    <SeekerNav
                        className={styles.dockNav}
                        clueCount={clues.length}
                        pendingCount={pendingQuestions.length}
                        activeView={panelView}
                        hintVisible={!askHintDismissed && panelView === null}
                        onDismissHint={dismissAskHint}
                        onOpen={(view, opener) => {
                            if (panelView !== view) panelOpener.current = opener;
                            openNav(view);
                        }}
                    />
                    <RemainingAreaBadge
                        className={styles.dockRemaining}
                        fraction={remaining}
                        conflict={conflictCauseId !== null}
                        canFit={searchArea !== null && remaining !== null}
                        onFit={fitRemainingArea}
                        onReview={reviewConflict}
                    />
                </div>
                {keyControl && (
                    <button
                        type="button"
                        className={styles.floatingKey}
                        data-testid="nav-ask"
                        data-control={keyControl}
                        aria-label={keyControl === "ask" ? "Ask" : "Close"}
                        aria-controls={keyControl === "close" ? "seeker-panel" : undefined}
                        aria-expanded={keyControl === "close"}
                        onClick={(event) => {
                            if (keyControl === "close") {
                                closeInvoker.current = "floating";
                                closePanel();
                            } else {
                                panelOpener.current = event.currentTarget;
                                openNav("ask");
                            }
                        }}
                    >
                        <span aria-hidden="true">+</span>
                        {keyControl === "ask" ? "Ask" : "Close"}
                    </button>
                )}
                {answerSummary && (
                    <AnswerSummary
                        record={answerSummary}
                        onUndo={undoAnswer}
                        onDismiss={resetAnswer}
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
                            isQuestionPanelView(panelView) &&
                            editingPendingId === null &&
                            !showingPendingDetail
                                ? backToAsk
                                : undefined
                        }
                        onClose={() => {
                            closeInvoker.current = "header";
                            closePanel();
                        }}
                        closeLabel={panelView === "settings" ? "Close settings" : undefined}
                        placement={placement}
                        asking={askingSurface}
                        floatingClose={keyControl === "close"}
                    >
                        {needsNewerVersion && (
                            <p className={panelStyles.conflict} role="alert">
                                Update the app to open your saved game. Changes here won’t be saved.
                            </p>
                        )}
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
                            <PendingQuestionPanel
                                {...pendingDetailProps}
                                handoff={handoff}
                                shareFallback={handoffFallback !== null}
                                previewAnswer={pendingPreviewAnswer}
                                previewOutcome={pendingPreviewOutcome}
                                onPreviewAnswerChange={setPendingPreviewAnswer}
                            />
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
                                        handoff={handoff}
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
                                        {...correctionPanelProps({
                                            kind: "radar",
                                            correction,
                                            readyQuestion,
                                            onReplace: replacePendingFromForm,
                                            onCancel: cancelPendingCorrection,
                                        })}
                                        onCancelEdit={cancelClueEdit}
                                        editedRadar={editingRadarId === null ? null : editingClue as Extract<Clue, { kind: "radar" }>}
                                        onEditClue={editClue}
                                        onUpdateClue={updateClue}
                                        pendingRemoveClue={pendingRemoveClue}
                                        onRequestRemoveClue={requestRemoveClue}
                                        onCancelRemoveClue={cancelRemoveClue}
                                        onConfirmRemoveClue={confirmRemoveClue}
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
                                        handoff={handoff}
                                        category={matchingCategory}
                                        onCategoryChange={chooseMatchingCategory}
                                        selection={matching.selection}
                                        anchor={matchingAnchor}
                                        isOverridden={matching.isOverridden}
                                        onUseNearest={() => patch({
                                            matchingChosenKey: null,
                                            matchingPreviewAnswer: null,
                                        })}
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
                                        {...correctionPanelProps({
                                            kind: "matching",
                                            correction,
                                            readyQuestion,
                                            onReplace: replacePendingFromForm,
                                            onCancel: cancelPendingCorrection,
                                        })}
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
                                        handoff={handoff}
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
                                        {...correctionPanelProps({
                                            kind: "thermometer",
                                            correction,
                                            readyQuestion,
                                            onReplace: replacePendingFromForm,
                                            onCancel: cancelPendingCorrection,
                                        })}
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
                                {panelView === "answer-review" && answerReview && (
                                    <AnswerReviewPanel
                                        resolution={answerReview}
                                        onRecord={recordReviewedAnswer}
                                        onDismiss={dismissAnswerReview}
                                        onEditClue={(clue) => {
                                            clearAnswerRouteFragment();
                                            dismissReview();
                                            editClue(clue);
                                        }}
                                        recordError={answerReviewRecordError}
                                        previewOutcome={answerReviewOutcome}
                                    />
                                )}
                                {panelView === "settings" && (
                                    <SettingsPanel
                                        layers={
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
                                        }
                                        isDarkMode={isDarkMode}
                                        onToggleDarkMode={toggleDarkMode}
                                        mapStyle={mapStyle}
                                        onMapStyleChange={setMapStyle}
                                        archives={archives}
                                        viewedArchiveId={viewedArchiveId}
                                        onToggleArchive={toggleArchive}
                                        onRestoreArchive={(archive) => {
                                            restoreArchive(archive);
                                            closePanel();
                                        }}
                                        pendingDeleteArchive={pendingDeleteArchive}
                                        onRequestDeleteArchive={requestRemoveArchive}
                                        onCancelDeleteArchive={cancelRemoveArchive}
                                        onConfirmDeleteArchive={confirmRemoveArchive}
                                        onStartNewGame={() => {
                                            if (!startNewGame()) {
                                                setNeedsNewerVersion(true);
                                                closePanel();
                                            }
                                        }}
                                        clearDataOpen={clearDataOpen}
                                        onRequestClearData={() => setClearDataOpen(true)}
                                        onCancelClearData={() => setClearDataOpen(false)}
                                        onConfirmClearData={confirmClearLocalData}
                                    />
                                )}
                            </>
                        )}
                    </SeekerPanel>
                )}
            </div>
        </div>
    );
}

export default App;
