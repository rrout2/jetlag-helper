import { useEffect, useMemo, useState } from "react";
import App from "./App";
import HiderRoot from "./components/Hider/HiderRoot";
import { darkTheme, lightTheme } from "./theme";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { parseAppRoute } from "./utils/hiderRoute";
import { loadDarkModeFromStorage } from "./utils/saveState";

function currentRoute() {
    return parseAppRoute(typeof window === "undefined" ? "" : window.location.hash);
}

function SeekerApp() {
    const [isDarkMode, setIsDarkMode] = useState<boolean>(
        loadDarkModeFromStorage
    );

    const theme = useMemo(
        () => (isDarkMode ? darkTheme : lightTheme),
        [isDarkMode]
    );
    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <App
                toggleDarkMode={() => setIsDarkMode(!isDarkMode)}
                isDarkMode={isDarkMode}
            />
        </ThemeProvider>
    );
}

export default function AppWrapper() {
    const [route, setRoute] = useState(currentRoute);

    useEffect(() => {
        const update = () => setRoute(currentRoute());
        window.addEventListener("hashchange", update);
        return () => window.removeEventListener("hashchange", update);
    }, []);

    if (route.kind === "seeker") return <SeekerApp />;
    return <HiderRoot route={route} />;
}
