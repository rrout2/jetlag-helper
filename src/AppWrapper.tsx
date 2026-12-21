import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import App from "./App";
import HiderRoot from "./components/Hider/HiderRoot";
import { seekerDarkTheme, seekerLightTheme } from "./theme";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { parseAppRoute } from "./utils/hiderRoute";
import { loadDarkModeFromStorage } from "./utils/saveState";

function currentRoute() {
    return parseAppRoute(typeof window === "undefined" ? "" : window.location.hash);
}

type SeekerAppProps = {
    /**
     * Seeker persistence registers a flush so leaving for a Hider route writes
     * the latest snapshot before this component unmounts. Direct Hider visits
     * never mount the Seeker app or register a writer.
     */
    registerFlush: (flush: (() => void) | null) => void;
};

function SeekerApp({ registerFlush }: SeekerAppProps) {
    const [isDarkMode, setIsDarkMode] = useState<boolean>(
        loadDarkModeFromStorage
    );

    // Scope Design F tokens to mounted Seeker routes, including Material
    // portals rendered under <html>. HiderRoot never sets this attribute.
    useLayoutEffect(() => {
        const root = document.documentElement;
        root.dataset.surface = "seeker";
        return () => {
            delete root.dataset.surface;
        };
    }, []);

    const theme = useMemo(
        () => (isDarkMode ? seekerDarkTheme : seekerLightTheme),
        [isDarkMode]
    );
    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <App
                toggleDarkMode={() => setIsDarkMode(!isDarkMode)}
                isDarkMode={isDarkMode}
                registerPersistenceFlush={registerFlush}
            />
        </ThemeProvider>
    );
}

export default function AppWrapper() {
    const [route, setRoute] = useState(currentRoute);
    const routeRef = useRef(route);
    const flushRef = useRef<(() => void) | null>(null);
    const registerFlush = useCallback((flush: (() => void) | null) => {
        flushRef.current = flush;
    }, []);

    useEffect(() => {
        const update = () => {
            const next = currentRoute();
            const previous = routeRef.current;
            // Leaving the Seeker for any Hider route (a readable question or a
            // recoverable unreadable link) unmounts the Seeker, so flush its
            // latest work first. Direct Hider visits never mount Seeker and
            // never register a writer.
            if (previous.kind === "seeker" && next.kind !== "seeker") {
                flushRef.current?.();
            }
            routeRef.current = next;
            setRoute(next);
        };
        window.addEventListener("hashchange", update);
        return () => window.removeEventListener("hashchange", update);
    }, []);

    if (route.kind === "seeker") return <SeekerApp registerFlush={registerFlush} />;
    return <HiderRoot route={route} />;
}
