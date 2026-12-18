import { CssBaseline, ThemeProvider } from "@mui/material";

import { darkTheme } from "../../theme";
import type { AppRoute } from "../../utils/hiderRoute";
import HiderInvalidLink from "./HiderInvalidLink";
import HiderQuestionPage from "./HiderQuestionPage";

export type HiderRootProps = {
    route: Exclude<AppRoute, { kind: "seeker" }>;
};

/**
 * Isolated Hider surface for inbound question routes. It has its own theme
 * wrapper and never mounts the Seeker app or its persistence hooks.
 */
export default function HiderRoot({ route }: HiderRootProps) {
    return (
        <ThemeProvider theme={darkTheme}>
            <CssBaseline />
            {route.kind === "hider-question" ? (
                <HiderQuestionPage key={route.routeKey} link={route.link} />
            ) : (
                <HiderInvalidLink />
            )}
        </ThemeProvider>
    );
}
