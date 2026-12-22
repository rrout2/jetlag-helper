import { createTheme } from "@mui/material/styles";

const SEEKER_FONT_UI = '"Helvetica Neue", Helvetica, Arial, system-ui, sans-serif';
const SEEKER_FONT_DISPLAY =
    '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';

const seekerLightColors = {
    paper: "#F7F3E8",
    raised: "#FFFCF4",
    inset: "#ECE4D2",
    paperHover: "#FFFFFF",
    rule: "#D4CCBA",
    ink: "#17242C",
    inkSecondary: "#3F4E56",
    action: "#0E6A5F",
    actionPressed: "#0A5249",
    actionWash: "#E2EEE9",
    signal: "#B83F27",
    error: "#A12E22",
    errorPressed: "#7F241B",
    warning: "#8A5A05",
    warningBg: "#FFF0CC",
} as const;

/** Legacy Field Kit theme retained unchanged for Hider routes. */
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

// Match the dark Field Kit tokens in index.css for Material's color utilities.
const seekerDarkColors = {
    paper: "#17242C",
    raised: "#223139",
    inset: "#111C22",
    paperHover: "#2D3F48",
    rule: "#52636A",
    ink: "#F7F3E8",
    inkSecondary: "#CED5D1",
    action: "#88D5C2",
    actionPressed: "#A9E5D6",
    actionWash: "#234540",
    signal: "#FFAD93",
    error: "#FFAFA1",
    errorPressed: "#FFCDC3",
    warning: "#FFD58B",
    warningBg: "#40321E",
};

function seekerFieldKitTheme(mode: "light" | "dark") {
    const colors = mode === "dark" ? seekerDarkColors : seekerLightColors;
    const disabled = mode === "dark" ? "rgba(206, 213, 209, 0.62)" : "rgba(63, 78, 86, 0.62)";
    const focusRing = `3px solid ${colors.signal}`;
    return createTheme({
        palette: {
            mode,
            background: { default: colors.paper, paper: colors.raised },
            primary: {
                main: colors.action,
                dark: colors.actionPressed,
                light: colors.actionWash,
                contrastText: colors.raised,
            },
            secondary: {
                main: colors.inkSecondary,
                contrastText: colors.raised,
            },
            error: {
                main: colors.error,
                dark: colors.errorPressed,
                contrastText: colors.raised,
            },
            warning: {
                main: colors.warning,
                light: colors.warningBg,
                contrastText: mode === "dark" ? colors.raised : colors.ink,
            },
            success: { main: colors.action },
            divider: colors.rule,
            text: {
                primary: colors.ink,
                secondary: colors.inkSecondary,
                disabled,
            },
            action: {
                active: colors.ink,
                hover: "var(--seeker-hover)",
                selected: colors.actionWash,
                focus: colors.signal,
                disabled,
                disabledBackground: colors.inset,
            },
        },
        typography: {
            fontFamily: SEEKER_FONT_UI,
            h1: { fontFamily: SEEKER_FONT_DISPLAY, fontWeight: 600 },
            h2: { fontFamily: SEEKER_FONT_DISPLAY, fontWeight: 600 },
            h3: { fontFamily: SEEKER_FONT_DISPLAY, fontWeight: 600 },
            button: { fontFamily: SEEKER_FONT_UI, fontWeight: 700, textTransform: "none" },
        },
        shape: { borderRadius: 4 },
        components: {
            MuiCssBaseline: {
                styleOverrides: {
                    body: {
                        backgroundColor: colors.paper,
                        color: colors.ink,
                        fontFamily: SEEKER_FONT_UI,
                    },
                },
            },
            MuiButtonBase: {
                styleOverrides: {
                    root: {
                        "&.Mui-focusVisible": {
                            outline: focusRing,
                            outlineOffset: 2,
                        },
                    },
                },
            },
            MuiButton: {
                defaultProps: { disableElevation: true },
                styleOverrides: {
                    root: {
                        minHeight: 44,
                        paddingInline: 14,
                        border: `1.5px solid ${colors.ink}`,
                        borderRadius: 4,
                        backgroundColor: colors.raised,
                        color: colors.ink,
                        fontFamily: SEEKER_FONT_UI,
                        fontWeight: 700,
                        textTransform: "none",
                        boxShadow: "none",
                        "&:hover": {
                            backgroundColor: colors.paperHover,
                            borderColor: colors.action,
                            boxShadow: "none",
                        },
                        "&.Mui-focusVisible, &:focus-visible": {
                            outline: focusRing,
                            outlineOffset: 2,
                        },
                        "&.Mui-disabled": {
                            backgroundColor: colors.inset,
                            borderColor: colors.rule,
                            color: colors.inkSecondary,
                            opacity: 0.62,
                        },
                    },
                    text: {
                        backgroundColor: colors.raised,
                        color: colors.ink,
                        border: `1.5px solid ${colors.ink}`,
                        "&:hover": {
                            backgroundColor: colors.paperHover,
                            borderColor: colors.action,
                        },
                    },
                    outlined: {
                        backgroundColor: colors.raised,
                        border: "1.5px solid currentColor",
                        "&:hover": {
                            backgroundColor: colors.paperHover,
                        },
                    },
                    contained: {
                        borderColor: colors.ink,
                        boxShadow: "none",
                        "&:hover": { boxShadow: "none" },
                    },
                },
            },
            MuiIconButton: {
                styleOverrides: {
                    root: {
                        width: 44,
                        height: 44,
                        borderRadius: 4,
                        color: colors.ink,
                        "&:hover": { backgroundColor: colors.paperHover },
                        "&.Mui-focusVisible, &:focus-visible": {
                            outline: focusRing,
                            outlineOffset: 2,
                        },
                    },
                },
            },
            MuiBackdrop: {
                styleOverrides: {
                    root: { backgroundColor: mode === "dark" ? "rgb(0 0 0 / 50%)" : "rgb(23 36 44 / 35%)" },
                },
            },
            MuiDialog: {
                styleOverrides: {
                    paper: {
                        backgroundColor: colors.raised,
                        color: colors.ink,
                        border: `1.5px solid ${colors.ink}`,
                        borderRadius: 12,
                        boxShadow: "var(--f-shadow-raised)",
                    },
                },
            },
            MuiDialogTitle: {
                styleOverrides: {
                    root: {
                        color: colors.ink,
                        fontFamily: SEEKER_FONT_DISPLAY,
                        fontWeight: 600,
                        fontSize: 24,
                        lineHeight: 1.15,
                    },
                },
            },
            MuiDialogContentText: {
                styleOverrides: {
                    root: { color: colors.inkSecondary },
                },
            },
            MuiDialogActions: {
                styleOverrides: {
                    root: {
                        gap: 8,
                        paddingInline: 24,
                        paddingBottom: 20,
                    },
                },
            },
            MuiPopover: {
                styleOverrides: {
                    paper: {
                        backgroundColor: colors.raised,
                        color: colors.ink,
                        border: `1.5px solid ${colors.ink}`,
                        borderRadius: 6,
                        boxShadow: "var(--f-shadow-raised)",
                    },
                },
            },
            MuiDivider: {
                styleOverrides: {
                    root: { borderColor: colors.rule },
                },
            },
            MuiSwitch: {
                styleOverrides: {
                    root: { width: 46, height: 28, padding: 0 },
                    switchBase: {
                        padding: 6,
                        color: colors.inkSecondary,
                        "&.Mui-checked": {
                            color: colors.raised,
                            transform: "translateX(18px)",
                            "& + .MuiSwitch-track": {
                                backgroundColor: colors.action,
                                borderColor: colors.actionPressed,
                                opacity: 1,
                            },
                        },
                        "&.Mui-focusVisible .MuiSwitch-thumb": {
                            outline: focusRing,
                            outlineOffset: 2,
                        },
                    },
                    thumb: {
                        width: 16,
                        height: 16,
                        boxShadow: "none",
                    },
                    track: {
                        boxSizing: "border-box",
                        borderRadius: 99,
                        backgroundColor: colors.inset,
                        border: `1.5px solid ${colors.ink}`,
                        opacity: 1,
                    },
                },
            },
            MuiFormControlLabel: {
                styleOverrides: {
                    root: { minHeight: 44 },
                },
            },
        },
    });
}

export const lightTheme = fieldKitTheme("light");
export const darkTheme = fieldKitTheme("dark");
export const seekerLightTheme = seekerFieldKitTheme("light");
export const seekerDarkTheme = seekerFieldKitTheme("dark");
