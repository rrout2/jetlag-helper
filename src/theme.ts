import { createTheme } from "@mui/material/styles";

const SEEKER_FONT_UI = '"Helvetica Neue", Helvetica, Arial, system-ui, sans-serif';
const SEEKER_FONT_DISPLAY =
    '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';

const SEEKER = {
    paper: "#F7F3E8",
    raised: "#FFFCF4",
    inset: "#ECE4D2",
    paperHover: "#FFFFFF",
    rule: "#D4CCBA",
    ruleStrong: "#6E7A7A",
    ink: "#17242C",
    inkSecondary: "#3F4E56",
    action: "#0E6A5F",
    actionPressed: "#0A5249",
    actionWash: "#E2EEE9",
    signal: "#B83F27",
    error: "#A12E22",
    errorPressed: "#7F241B",
    errorBg: "#FBE6DF",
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

/**
 * Design F Seeker theme. palette.mode still mirrors the stored Dark Mode
 * preference so map/display preferences stay independent, while every Seeker
 * control renders on the same warm-paper palette on both map styles.
 */
function seekerFieldKitTheme(mode: "light" | "dark") {
    const focusRing = `3px solid ${SEEKER.signal}`;
    return createTheme({
        palette: {
            mode,
            background: { default: SEEKER.paper, paper: SEEKER.raised },
            primary: {
                main: SEEKER.action,
                dark: SEEKER.actionPressed,
                light: SEEKER.actionWash,
                contrastText: SEEKER.raised,
            },
            secondary: {
                main: SEEKER.inkSecondary,
                contrastText: SEEKER.raised,
            },
            error: {
                main: SEEKER.error,
                dark: SEEKER.errorPressed,
                contrastText: SEEKER.raised,
            },
            warning: {
                main: SEEKER.warning,
                light: SEEKER.warningBg,
                contrastText: SEEKER.ink,
            },
            success: { main: SEEKER.action },
            divider: SEEKER.rule,
            text: {
                primary: SEEKER.ink,
                secondary: SEEKER.inkSecondary,
                disabled: "rgba(63, 78, 86, 0.62)",
            },
            action: {
                active: SEEKER.ink,
                hover: "rgba(23, 36, 44, 0.07)",
                selected: SEEKER.actionWash,
                focus: SEEKER.signal,
                disabled: "rgba(63, 78, 86, 0.62)",
                disabledBackground: SEEKER.inset,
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
                        backgroundColor: SEEKER.paper,
                        color: SEEKER.ink,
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
                        border: `1.5px solid ${SEEKER.ink}`,
                        borderRadius: 4,
                        backgroundColor: SEEKER.raised,
                        color: SEEKER.ink,
                        fontFamily: SEEKER_FONT_UI,
                        fontWeight: 700,
                        textTransform: "none",
                        boxShadow: "none",
                        "&:hover": {
                            backgroundColor: SEEKER.paperHover,
                            borderColor: SEEKER.action,
                            boxShadow: "none",
                        },
                        "&.Mui-focusVisible, &:focus-visible": {
                            outline: focusRing,
                            outlineOffset: 2,
                        },
                        "&.Mui-disabled": {
                            backgroundColor: SEEKER.inset,
                            borderColor: SEEKER.rule,
                            color: SEEKER.inkSecondary,
                            opacity: 0.62,
                        },
                    },
                    text: {
                        backgroundColor: SEEKER.raised,
                        color: SEEKER.ink,
                        border: `1.5px solid ${SEEKER.ink}`,
                        "&:hover": {
                            backgroundColor: SEEKER.paperHover,
                            borderColor: SEEKER.action,
                        },
                    },
                    outlined: {
                        backgroundColor: SEEKER.raised,
                        border: "1.5px solid currentColor",
                        "&:hover": {
                            backgroundColor: SEEKER.paperHover,
                        },
                    },
                    contained: {
                        borderColor: SEEKER.ink,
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
                        color: SEEKER.ink,
                        "&:hover": { backgroundColor: SEEKER.paperHover },
                        "&.Mui-focusVisible, &:focus-visible": {
                            outline: focusRing,
                            outlineOffset: 2,
                        },
                    },
                },
            },
            MuiBackdrop: {
                styleOverrides: {
                    root: { backgroundColor: "rgb(23 36 44 / 35%)" },
                },
            },
            MuiDialog: {
                styleOverrides: {
                    paper: {
                        backgroundColor: SEEKER.raised,
                        color: SEEKER.ink,
                        border: `1.5px solid ${SEEKER.ink}`,
                        borderRadius: 12,
                        boxShadow: "3px 3px 0 rgb(23 36 44 / 14%)",
                    },
                },
            },
            MuiDialogTitle: {
                styleOverrides: {
                    root: {
                        color: SEEKER.ink,
                        fontFamily: SEEKER_FONT_DISPLAY,
                        fontWeight: 600,
                        fontSize: 24,
                        lineHeight: 1.15,
                    },
                },
            },
            MuiDialogContentText: {
                styleOverrides: {
                    root: { color: SEEKER.inkSecondary },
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
                        backgroundColor: SEEKER.raised,
                        color: SEEKER.ink,
                        border: `1.5px solid ${SEEKER.ink}`,
                        borderRadius: 6,
                        boxShadow: "3px 3px 0 rgb(23 36 44 / 14%)",
                    },
                },
            },
            MuiDivider: {
                styleOverrides: {
                    root: { borderColor: SEEKER.rule },
                },
            },
            MuiSwitch: {
                styleOverrides: {
                    root: { width: 46, height: 28, padding: 0 },
                    switchBase: {
                        padding: 6,
                        color: SEEKER.inkSecondary,
                        "&.Mui-checked": {
                            color: SEEKER.raised,
                            transform: "translateX(18px)",
                            "& + .MuiSwitch-track": {
                                backgroundColor: SEEKER.action,
                                borderColor: SEEKER.actionPressed,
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
                        backgroundColor: SEEKER.inset,
                        border: `1.5px solid ${SEEKER.ink}`,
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
