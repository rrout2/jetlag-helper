import { createTheme } from "@mui/material/styles";

function fieldKitTheme(mode: "light" | "dark") {
    return createTheme({
        palette: {
            mode,
            primary: { main: "#d8c88a", contrastText: "#141915" },
            error: { main: "#f2a9a0" },
        },
        typography: { fontFamily: "var(--seeker-font)" },
        shape: { borderRadius: 6 },
    });
}

export const lightTheme = fieldKitTheme("light");
export const darkTheme = fieldKitTheme("dark");
