import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Page } from "playwright-core";

import {
    darkTheme,
    lightTheme,
    seekerDarkTheme,
    seekerLightTheme,
} from "../src/theme.ts";
import {
    CHINESE_HOSPITAL_PIN,
    landmarkMatchingQuestion,
    questionLink,
} from "./hiderQuestionFixtures.ts";
import { advance } from "./seekerRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const PAPER = "#F7F3E8";
const RAISED = "#FFFCF4";
const INSET = "#ECE4D2";
const RULE = "#D4CCBA";
const STRONG = "#6E7A7A";
const INK = "#17242C";
const INK_SECONDARY = "#3F4E56";
const ACTION = "#0E6A5F";
const ACTION_PRESSED = "#0A5249";
const ACTION_WASH = "#E2EEE9";
const SIGNAL = "#B83F27";
const ERROR = "#A12E22";
const ERROR_BG = "#FBE6DF";
const WARNING = "#8A5A05";
const WARNING_BG = "#FFF0CC";

function channel(value: number): number {
    const normalized = value / 255;
    return normalized <= 0.03928
        ? normalized / 12.92
        : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
    const value = hex.replace("#", "");
    const [r, g, b] = [0, 2, 4].map((offset) =>
        channel(Number.parseInt(value.slice(offset, offset + 2), 16))
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
    const light = Math.max(luminance(foreground), luminance(background));
    const dark = Math.min(luminance(foreground), luminance(background));
    return (light + 0.05) / (dark + 0.05);
}

async function waitForDisabled(page: Page, testId: string): Promise<void> {
    await page.waitForFunction((id) => {
        const button = document.querySelector(
            `[data-testid="${id}"]`
        ) as HTMLButtonElement | null;
        return Boolean(button?.disabled);
    }, testId);
}

async function tabToTestId(page: Page, testIds: readonly string[]): Promise<string> {
    await page.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
    });
    for (let index = 0; index < 120; index++) {
        await page.keyboard.press("Tab");
        const active = await page.evaluate(() =>
            document.activeElement?.getAttribute("data-testid") ?? null
        );
        if (active && testIds.includes(active)) return active;
    }
    assert.fail(`Tab never reached ${testIds.join(", ")}.`);
}

test("Seeker F tokens use the paper/ink palette, accessible contrast and local stacks while Hider keeps legacy tokens", () => {
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
    const themeSource = readFileSync(new URL("../src/theme.ts", import.meta.url), "utf8");
    const mapColors = readFileSync(
        new URL("../src/components/SeekerMap/mapColors.ts", import.meta.url),
        "utf8"
    );

    // Scoped token block exists beside the unchanged legacy :root defaults.
    assert.match(css, /:root\s*\{[\s\S]*--seeker-solid:\s*#141915/i);
    assert.match(css, /:root\[data-surface="seeker"\]/);
    for (const expected of [
        "--f-paper: #F7F3E8",
        "--f-raised: #FFFCF4",
        "--f-inset: #ECE4D2",
        "--f-rule: #D4CCBA",
        "--f-rule-strong: #6E7A7A",
        "--f-ink: #17242C",
        "--f-ink-secondary: #3F4E56",
        "--f-action: #0E6A5F",
        "--f-action-pressed: #0A5249",
        "--f-signal: #B83F27",
        "--f-error: #A12E22",
        "--f-error-bg: #FBE6DF",
        "--f-warning: #8A5A05",
        "--f-warning-bg: #FFF0CC",
    ]) {
        assert.ok(
            css.toUpperCase().includes(expected.toUpperCase()),
            `index.css declares ${expected}`
        );
    }
    for (const layoutToken of [
        "--f-key-size:",
        "--f-key-size-compact:",
        "--f-key-size-wide:",
        "--f-dock-height:",
        "--f-sheet-inset:",
        "--f-safe-bottom:",
        "--f-rail-width:",
    ]) {
        assert.ok(css.includes(layoutToken), `index.css exposes layout token ${layoutToken}`);
    }
    assert.equal(
        /@font-face|fonts\.googleapis|@import\s+url/i.test(css),
        false,
        "no network font dependency"
    );

    // Geographic and clue colours remain owned by mapColors.ts, not theme tokens.
    for (const mapColor of [
        'REMAINING_AREA_COLOR = "#168579"',
        'RADAR_COLOR = "#d88a27"',
        'MATCHING_COLOR = "#4f8fd8"',
        'THERMOMETER_START_COLOR = "#2f6fdf"',
        'THERMOMETER_FINISH_COLOR = "#d8382f"',
        'PENDING_COLOR = "#7a5cd8"',
    ]) {
        assert.ok(mapColors.includes(mapColor), `mapColors.ts keeps ${mapColor}`);
    }
    for (const forbidden of ["#168579", "#d88a27", "#4f8fd8", "#2f6fdf", "#d8382f", "#7a5cd8"]) {
        assert.equal(css.toLowerCase().includes(forbidden), false, `${forbidden} stays out of index.css`);
        assert.equal(themeSource.toLowerCase().includes(forbidden), false, `${forbidden} stays out of theme.ts`);
    }

    // Theme scoping: Hider keeps its legacy charcoal/gold theme.
    assert.equal(darkTheme.palette.mode, "dark");
    assert.equal(darkTheme.palette.primary.main.toLowerCase(), "#d8c88a");
    assert.equal(darkTheme.shape.borderRadius, 6);
    assert.equal(lightTheme.palette.mode, "light");
    assert.equal(lightTheme.palette.primary.main.toLowerCase(), "#d8c88a");

    assert.equal(seekerLightTheme.palette.mode, "light");
    assert.equal(seekerLightTheme.palette.background.default, PAPER);
    assert.equal(seekerLightTheme.palette.background.paper, RAISED);
    assert.equal(seekerLightTheme.palette.primary.main, ACTION);
    assert.equal(seekerLightTheme.palette.primary.dark, ACTION_PRESSED);
    assert.equal(seekerLightTheme.palette.error.main, ERROR);
    assert.equal(seekerLightTheme.palette.warning.main, WARNING);
    assert.equal(seekerLightTheme.palette.text.primary, INK);
    assert.equal(seekerLightTheme.palette.text.secondary, INK_SECONDARY);
    assert.equal(seekerLightTheme.palette.divider, RULE);
    assert.equal(seekerLightTheme.shape.borderRadius, 4);

    const dark = seekerDarkTheme.palette;
    assert.equal(dark.mode, "dark");
    assert.equal(seekerDarkTheme.shape.borderRadius, 4);
    for (const surface of [dark.background.default, dark.background.paper]) {
        assert.ok(contrast(dark.text.primary, surface) >= 7);
        assert.ok(contrast(dark.text.secondary, surface) >= 4.5);
        assert.ok(contrast(dark.primary.main, surface) >= 4.5);
        assert.ok(contrast(dark.error.main, surface) >= 4.5);
        assert.ok(contrast(dark.warning.main, surface) >= 4.5);
    }

    // Contrast holds for text/control pairs on both map styles.
    assert.ok(contrast(INK, PAPER) >= 7);
    assert.ok(contrast(INK, RAISED) >= 7);
    assert.ok(contrast(INK_SECONDARY, PAPER) >= 4.5);
    assert.ok(contrast(ACTION, PAPER) >= 4.5);
    assert.ok(contrast(RAISED, ACTION) >= 4.5);
    assert.ok(contrast(ACTION_PRESSED, PAPER) >= 4.5);
    assert.ok(contrast(SIGNAL, PAPER) >= 4.5);
    assert.ok(contrast(STRONG, PAPER) >= 3);
    assert.ok(contrast(STRONG, RAISED) >= 3);
    assert.ok(contrast(INK, INSET) >= 4.5);
    assert.ok(contrast(INK, ACTION_WASH) >= 4.5);
    assert.ok(contrast(ERROR, ERROR_BG) >= 4.5);
    assert.ok(contrast(WARNING, WARNING_BG) >= 4.5);
});

test("phone Seeker Ask, guided input, dialog and map controls match F with keyboard focus and primitive states", {
    timeout: 90_000,
}, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await page.locator(".mapboxgl-ctrl-group").first().waitFor();

        const shell = await page.evaluate(() => {
            const root = document.documentElement;
            const rootStyle = getComputedStyle(root);
            const bodyStyle = getComputedStyle(document.body);
            const token = (name: string) => rootStyle.getPropertyValue(name).trim();
            const group = document.querySelector<HTMLElement>(".mapboxgl-ctrl-group");
            const icon = document.querySelector<HTMLElement>(
                ".mapboxgl-ctrl-group .mapboxgl-ctrl-icon"
            );
            const settings = document.querySelector<HTMLElement>(
                'button[aria-label="Map settings"]'
            );
            const groupStyle = group ? getComputedStyle(group) : null;
            const settingsStyle = settings ? getComputedStyle(settings) : null;
            const settingsRect = settings?.getBoundingClientRect();
            return {
                surface: root.dataset.surface ?? null,
                tokens: {
                    paper: token("--f-paper").toUpperCase(),
                    raised: token("--f-raised").toUpperCase(),
                    inset: token("--f-inset").toUpperCase(),
                    rule: token("--f-rule").toUpperCase(),
                    strong: token("--f-rule-strong").toUpperCase(),
                    ink: token("--f-ink").toUpperCase(),
                    inkSecondary: token("--f-ink-secondary").toUpperCase(),
                    action: token("--f-action").toUpperCase(),
                    pressed: token("--f-action-pressed").toUpperCase(),
                    signal: token("--f-signal").toUpperCase(),
                    actionWash: token("--f-action-wash").toUpperCase(),
                    error: token("--f-error").toUpperCase(),
                    errorBg: token("--f-error-bg").toUpperCase(),
                    warning: token("--f-warning").toUpperCase(),
                    warningBg: token("--f-warning-bg").toUpperCase(),
                    fontDisplay: token("--f-font-display"),
                    fontUi: token("--f-font-ui"),
                    fontMono: token("--f-font-mono"),
                    radiusControl: token("--f-radius-control"),
                    radiusCard: token("--f-radius-card"),
                    radiusSheet: token("--f-radius-sheet"),
                    edgeInk: token("--f-edge-ink"),
                    shadowRaised: token("--f-shadow-raised"),
                    keySize: token("--f-key-size"),
                    keyCompact: token("--f-key-size-compact"),
                    keyWide: token("--f-key-size-wide"),
                    keyInset: token("--f-key-inset"),
                    dockHeight: token("--f-dock-height"),
                    sheetInset: token("--f-sheet-inset"),
                    railWidth: token("--f-rail-width"),
                    safeBottom: token("--f-safe-bottom"),
                },
                body: {
                    background: bodyStyle.backgroundColor,
                    color: bodyStyle.color,
                    fontFamily: bodyStyle.fontFamily,
                    colorScheme: bodyStyle.colorScheme,
                },
                mapGroup: groupStyle
                    ? {
                          background: groupStyle.backgroundColor,
                          borderColor: groupStyle.borderTopColor,
                          borderWidth: groupStyle.borderTopWidth,
                          radius: groupStyle.borderRadius,
                          shadow: groupStyle.boxShadow,
                      }
                    : null,
                mapIconFilter: icon ? getComputedStyle(icon).filter : null,
                settings: settingsStyle && settingsRect
                    ? {
                          background: settingsStyle.backgroundColor,
                          color: settingsStyle.color,
                          borderColor: settingsStyle.borderTopColor,
                          radius: settingsStyle.borderRadius,
                          width: settingsRect.width,
                          height: settingsRect.height,
                      }
                    : null,
            };
        });

        assert.equal(shell.surface, "seeker");
        assert.deepEqual(shell.tokens, {
            paper: PAPER,
            raised: RAISED,
            inset: INSET,
            rule: RULE,
            strong: STRONG,
            ink: INK,
            inkSecondary: INK_SECONDARY,
            action: ACTION,
            pressed: ACTION_PRESSED,
            signal: SIGNAL,
            actionWash: ACTION_WASH,
            error: ERROR,
            errorBg: ERROR_BG,
            warning: WARNING,
            warningBg: WARNING_BG,
            fontDisplay: '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
            fontUi: '"Helvetica Neue", Helvetica, Arial, system-ui, sans-serif',
            fontMono: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
            radiusControl: "4px",
            radiusCard: "6px",
            radiusSheet: "12px",
            edgeInk: "1.5px",
            shadowRaised: "3px 3px 0 rgb(23 36 44 / 14%)",
            keySize: "78px",
            keyCompact: "72px",
            keyWide: "92px",
            keyInset: "12px",
            dockHeight: "62px",
            sheetInset: "8px",
            railWidth: "336px",
            safeBottom: "0px",
        });
        assert.equal(shell.body.background, "rgb(247, 243, 232)");
        assert.equal(shell.body.color, "rgb(23, 36, 44)");
        assert.match(shell.body.fontFamily, /Helvetica Neue/);
        assert.equal(shell.body.colorScheme, "light");

        assert.equal(shell.mapGroup?.background, "rgb(255, 252, 244)");
        assert.equal(shell.mapGroup?.borderColor, "rgb(23, 36, 44)");
        const mapBorderWidth = Number.parseFloat(shell.mapGroup?.borderWidth ?? "0");
        assert.ok(mapBorderWidth >= 1 && mapBorderWidth <= 1.5);
        assert.equal(shell.mapGroup?.radius, "4px");
        assert.match(shell.mapGroup?.shadow ?? "", /3px 3px 0/);
        assert.equal(shell.mapIconFilter, "none");
        assert.ok(shell.settings);
        assert.equal(shell.settings!.background, "rgb(255, 252, 244)");
        assert.equal(shell.settings!.color, "rgb(23, 36, 44)");
        assert.equal(shell.settings!.borderColor, "rgb(23, 36, 44)");
        assert.equal(shell.settings!.radius, "4px");
        assert.ok(shell.settings!.width >= 44 && shell.settings!.height >= 44);

        // Open Ask and keyboard-focus one of its rows.
        await page.getByTestId("nav-ask").click();
        await advance(page);
        await page.getByTestId("ask-panel").waitFor();
        const ask = await page.evaluate(() => {
            const title = document.querySelector<HTMLElement>(
                '[data-testid="clue-panel-body"] header strong'
            );
            const choice = document.querySelector<HTMLElement>('[data-testid="ask-radar"]');
            const titleStyle = title ? getComputedStyle(title) : null;
            const choiceStyle = choice ? getComputedStyle(choice) : null;
            return {
                titleFamily: titleStyle?.fontFamily ?? "",
                titleColor: titleStyle?.color ?? "",
                choiceBackground: choiceStyle?.backgroundColor ?? "",
                choiceBorder: choiceStyle?.borderTopColor ?? "",
                choiceColor: choiceStyle?.color ?? "",
                choiceRadius: choiceStyle?.borderRadius ?? "",
                choiceShadow: choiceStyle?.boxShadow ?? "",
                choiceWrap: choiceStyle?.overflowWrap ?? "",
                choiceWhiteSpace: choiceStyle?.whiteSpace ?? "",
                choiceBox: choice?.getBoundingClientRect().toJSON() ?? null,
            };
        });
        assert.match(ask.titleFamily, /Iowan Old Style/);
        assert.equal(ask.titleColor, "rgb(23, 36, 44)");
        assert.equal(ask.choiceBackground, "rgb(255, 252, 244)");
        assert.equal(ask.choiceBorder, "rgb(110, 122, 122)");
        assert.equal(ask.choiceColor, "rgb(23, 36, 44)");
        assert.equal(ask.choiceRadius, "6px");
        assert.equal(ask.choiceShadow, "none");
        assert.equal(ask.choiceWrap, "anywhere");
        assert.equal(ask.choiceWhiteSpace, "normal");
        assert.ok(ask.choiceBox.width >= 44 && ask.choiceBox.height >= 44);

        const focusedId = await tabToTestId(page, ["ask-radar"]);
        assert.equal(focusedId, "ask-radar");
        const focus = await page.evaluate(() => {
            const active = document.activeElement;
            if (!(active instanceof HTMLElement)) return null;
            const style = getComputedStyle(active);
            return {
                visible: active.matches(":focus-visible"),
                style: style.outlineStyle,
                width: style.outlineWidth,
                color: style.outlineColor,
                offset: style.outlineOffset,
            };
        });
        assert.deepEqual(focus, {
            visible: true,
            style: "solid",
            width: "3px",
            color: "rgb(184, 63, 39)",
            offset: "2px",
        });

        // Guided Radar radius step: 16px input, 44px target, disabled and error states.
        await page.getByTestId("ask-radar").click();
        await advance(page);
        await page
            .locator('[data-testid="radar-form"][data-guided-step="radius"]')
            .waitFor();
        await page.getByTestId("radar-radius").fill("");
        await waitForDisabled(page, "radar-radius-continue");
        await page.waitForFunction(() => {
            const button = document.querySelector<HTMLElement>(
                '[data-testid="radar-radius-continue"]'
            );
            return Boolean(button && getComputedStyle(button).backgroundColor === "rgb(236, 228, 210)");
        });
        const radius = await page.evaluate(() => {
            const input = document.querySelector<HTMLElement>('[data-testid="radar-radius"]');
            const disabled = document.querySelector<HTMLElement>(
                '[data-testid="radar-radius-continue"]'
            );
            const inputStyle = input ? getComputedStyle(input) : null;
            const disabledStyle = disabled ? getComputedStyle(disabled) : null;
            const inputRect = input?.getBoundingClientRect();
            return {
                inputFont: inputStyle?.fontSize ?? "",
                inputBackground: inputStyle?.backgroundColor ?? "",
                inputBorder: inputStyle?.borderTopColor ?? "",
                inputColor: inputStyle?.color ?? "",
                inputRadius: inputStyle?.borderRadius ?? "",
                inputMinHeight: inputStyle?.minHeight ?? "",
                inputHeight: inputRect?.height ?? 0,
                disabled: disabled instanceof HTMLButtonElement && disabled.disabled,
                disabledBackground: disabledStyle?.backgroundColor ?? "",
                disabledColor: disabledStyle?.color ?? "",
                disabledBorder: disabledStyle?.borderTopColor ?? "",
                disabledOpacity: disabledStyle?.opacity ?? "",
                disabledCursor: disabledStyle?.cursor ?? "",
                disabledMinHeight: disabledStyle?.minHeight ?? "",
                disabledTransition: disabledStyle?.transitionDuration ?? "",
            };
        });
        assert.equal(radius.inputFont, "16px");
        assert.equal(radius.inputBackground, "rgb(255, 252, 244)");
        assert.equal(radius.inputBorder, "rgb(110, 122, 122)");
        assert.equal(radius.inputColor, "rgb(23, 36, 44)");
        assert.equal(radius.inputRadius, "4px");
        assert.equal(radius.inputMinHeight, "44px");
        assert.ok(radius.inputHeight >= 44);
        assert.equal(radius.disabled, true);
        assert.equal(radius.disabledBackground, "rgb(236, 228, 210)");
        assert.equal(radius.disabledColor, "rgb(63, 78, 86)");
        assert.equal(radius.disabledBorder, "rgb(212, 204, 186)");
        assert.equal(radius.disabledOpacity, "0.62");
        assert.equal(radius.disabledCursor, "not-allowed");
        assert.ok(Number.parseFloat(radius.disabledMinHeight) >= 44);
        assert.match(radius.disabledTransition, /0\.16s/);

        await page.getByTestId("radar-radius").fill("-1");
        const error = await page.locator('[data-testid="radar-radius-error"]').evaluate((element) => {
            const style = getComputedStyle(element);
            return {
                color: style.color,
                background: style.backgroundColor,
                borderLeftColor: style.borderLeftColor,
                borderLeftWidth: style.borderLeftWidth,
            };
        });
        assert.deepEqual(error, {
            color: "rgb(161, 46, 34)",
            background: "rgb(251, 230, 223)",
            borderLeftColor: "rgb(161, 46, 34)",
            borderLeftWidth: "2px",
        });
        await page.getByTestId("clue-panel-close").click();
        await advance(page);
        await page.locator('[data-testid="clue-panel-body"]').waitFor({ state: "detached" });

        // Selected and disabled primitives in Layers.
        await page.getByTestId("nav-settings").click();
        await advance(page);
        await page.getByTestId("layers-panel").waitFor();
        const layers = await page.evaluate(() => {
            const selected = document.querySelector<HTMLInputElement>(
                '[data-testid="layers-overlay"] input[role="switch"]'
            );
            const track = document.querySelector('[data-testid="layers-overlay"] .MuiSwitch-track');
            const clear = document.querySelector<HTMLElement>('[data-testid="layers-clear"]');
            const trackStyle = track ? getComputedStyle(track) : null;
            const clearStyle = clear ? getComputedStyle(clear) : null;
            return {
                selectedChecked: selected?.checked,
                selectedBackground: trackStyle?.backgroundColor ?? "",
                selectedOpacity: trackStyle?.opacity ?? "",
                clearDisabled: clear instanceof HTMLButtonElement && clear.disabled,
                clearBackground: clearStyle?.backgroundColor ?? "",
                clearColor: clearStyle?.color ?? "",
                clearCursor: clearStyle?.cursor ?? "",
            };
        });
        assert.equal(layers.selectedChecked, true);
        assert.equal(layers.selectedBackground, "rgb(14, 106, 95)");
        assert.equal(layers.selectedOpacity, "1");
        assert.equal(layers.clearDisabled, true);
        assert.equal(layers.clearBackground, "rgb(236, 228, 210)");
        assert.equal(layers.clearColor, "rgb(63, 78, 86)");
        assert.equal(layers.clearCursor, "not-allowed");
        await page.getByTestId("clue-panel-close").click();
        await advance(page);
        await page.locator('[data-testid="clue-panel-body"]').waitFor({ state: "detached" });

        // Material settings dialog inherits the Seeker F theme via the portal.
        await page.locator('button[aria-label="Map settings"]').click();
        await page.getByTestId("settings-panel").waitFor();
        await page.getByTestId("settings-clear-data").click();
        await page.locator('[role="dialog"]').waitFor();
        const dialog = await page.evaluate(() => {
            const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
            const paper = dialog;
            const title = dialog?.querySelector<HTMLElement>("h2");
            const cancel = document.querySelector<HTMLElement>(
                '[data-testid="clear-data-cancel"]'
            );
            const confirm = document.querySelector<HTMLElement>(
                '[data-testid="clear-data-confirm"]'
            );
            const paperStyle = paper ? getComputedStyle(paper) : null;
            const titleStyle = title ? getComputedStyle(title) : null;
            const cancelStyle = cancel ? getComputedStyle(cancel) : null;
            const confirmStyle = confirm ? getComputedStyle(confirm) : null;
            const cancelRect = cancel?.getBoundingClientRect();
            return {
                paperBackground: paperStyle?.backgroundColor ?? "",
                paperColor: paperStyle?.color ?? "",
                paperBorder: paperStyle?.borderTopColor ?? "",
                paperRadius: paperStyle?.borderRadius ?? "",
                paperShadow: paperStyle?.boxShadow ?? "",
                titleFamily: titleStyle?.fontFamily ?? "",
                titleColor: titleStyle?.color ?? "",
                cancelBackground: cancelStyle?.backgroundColor ?? "",
                cancelColor: cancelStyle?.color ?? "",
                cancelBorder: cancelStyle?.borderTopColor ?? "",
                cancelMinHeight: cancelStyle?.minHeight ?? "",
                cancelHeight: cancelRect?.height ?? 0,
                confirmBackground: confirmStyle?.backgroundColor ?? "",
                confirmColor: confirmStyle?.color ?? "",
                confirmBorder: confirmStyle?.borderTopColor ?? "",
            };
        });
        assert.equal(dialog.paperBackground, "rgb(255, 252, 244)");
        assert.equal(dialog.paperColor, "rgb(23, 36, 44)");
        assert.equal(dialog.paperBorder, "rgb(23, 36, 44)");
        assert.equal(dialog.paperRadius, "12px");
        assert.match(dialog.paperShadow, /3px 3px 0/);
        assert.match(dialog.titleFamily, /Iowan Old Style/);
        assert.equal(dialog.titleColor, "rgb(23, 36, 44)");
        assert.equal(dialog.cancelBackground, "rgb(255, 252, 244)");
        assert.equal(dialog.cancelColor, "rgb(23, 36, 44)");
        assert.equal(dialog.cancelBorder, "rgb(23, 36, 44)");
        assert.ok(dialog.cancelHeight >= 44);
        assert.equal(dialog.confirmBackground, "rgb(161, 46, 34)");
        assert.equal(dialog.confirmColor, "rgb(255, 252, 244)");

        const dialogFocus = await tabToTestId(page, [
            "clear-data-cancel",
            "clear-data-confirm",
        ]);
        const dialogFocusStyle = await page.evaluate(() => {
            const active = document.activeElement;
            if (!(active instanceof HTMLElement)) return null;
            const style = getComputedStyle(active);
            return {
                id: active.getAttribute("data-testid"),
                outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
                offset: style.outlineOffset,
            };
        });
        assert.ok(dialogFocusStyle);
        assert.equal(dialogFocusStyle!.id, dialogFocus);
        assert.equal(dialogFocusStyle!.outline, "3px solid rgb(184, 63, 39)");
        assert.equal(dialogFocusStyle!.offset, "2px");

        // Reduced-motion preferences collapse Seeker motion durations.
        await page.emulateMedia({ reducedMotion: "reduce" });
        const reducedDuration = await page
            .locator('[data-testid="clear-data-cancel"]')
            .evaluate((element) => getComputedStyle(element).transitionDuration);
        assert.match(reducedDuration, /(^|,\s*)(0\.01ms|1e-05s|0s)/);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Seeker F paper UI holds on a saved dark map with conflict warning while preferences stay independent", {
    timeout: 60_000,
}, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        const preferences = {
            isDarkMode: false,
            landmarkLayers: [],
            overlayVisible: true,
            clueBoundariesVisible: true,
            mapStyle: "dark",
            viewState: { longitude: CENTER.longitude, latitude: CENTER.latitude, zoom: 12 },
        };
        const game = {
            version: 2,
            clues: [
                {
                    id: "clue-off",
                    kind: "radar",
                    label: "Radar",
                    answer: "exclude",
                    enabled: false,
                    center: { longitude: -122.43, latitude: 37.76 },
                    radiusMiles: 0.5,
                    answeredAt: "2026-01-01T00:00:00.000Z",
                },
                {
                    id: "clue-keep-a",
                    kind: "radar",
                    label: "Radar",
                    answer: "keep",
                    enabled: true,
                    center: { longitude: -122.45, latitude: 37.78 },
                    radiusMiles: 0.25,
                    answeredAt: "2026-01-01T00:01:00.000Z",
                },
                {
                    id: "clue-keep-b",
                    kind: "radar",
                    label: "Radar",
                    answer: "keep",
                    enabled: true,
                    center: { longitude: -122.4, latitude: 37.73 },
                    radiusMiles: 0.25,
                    answeredAt: "2026-01-01T00:02:00.000Z",
                },
            ],
            pendingQuestions: [],
        };
        await page.context().addInitScript(({ prefs, state }) => {
            if (sessionStorage.getItem("__design-f-dark-seeded")) return;
            localStorage.setItem("jetlag-helper-preferences", JSON.stringify(prefs));
            localStorage.setItem("jetlag-helper-state", JSON.stringify(state));
            sessionStorage.setItem("__design-f-dark-seeded", "1");
        }, { prefs: preferences, state: game });
        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.waitForFunction(() =>
            document.querySelector("[data-map-style]")?.getAttribute("data-map-style") === "dark"
        );

        const base = await page.evaluate(() => {
            const body = getComputedStyle(document.body);
            return {
                surface: document.documentElement.dataset.surface ?? null,
                background: body.backgroundColor,
                color: body.color,
            };
        });
        assert.equal(base.surface, "seeker");
        assert.equal(base.background, "rgb(247, 243, 232)");
        assert.equal(base.color, "rgb(23, 36, 44)");

        await page.getByTestId("nav-clues").click();
        await advance(page);
        await page.locator('[data-testid="clue-panel-body"]').waitFor();
        await page.locator('[data-testid="clue-conflict"]').waitFor();
        const resolved = await page.evaluate(() => {
            const sheet = document.querySelector<HTMLElement>('[data-testid="clue-panel-body"]');
            const conflict = document.querySelector<HTMLElement>('[data-testid="clue-conflict"]');
            const row = document.querySelector<HTMLElement>('[data-testid="clue-row"]');
            const sheetStyle = sheet ? getComputedStyle(sheet) : null;
            const conflictStyle = conflict ? getComputedStyle(conflict) : null;
            const ledger = row?.parentElement;
            const ledgerStyle = ledger ? getComputedStyle(ledger) : null;
            return {
                sheetBackground: sheetStyle?.backgroundColor ?? "",
                sheetColor: sheetStyle?.color ?? "",
                conflictColor: conflictStyle?.color ?? "",
                conflictBackground: conflictStyle?.backgroundColor ?? "",
                conflictBorder: conflictStyle?.borderTopColor ?? "",
                ledgerBackground: ledgerStyle?.backgroundColor ?? "",
                ledgerBorder: ledgerStyle?.borderTopColor ?? "",
                ledgerRadius: ledgerStyle?.borderRadius ?? "",
            };
        });
        assert.equal(resolved.sheetBackground, "rgb(247, 243, 232)");
        assert.equal(resolved.sheetColor, "rgb(23, 36, 44)");
        assert.equal(resolved.conflictColor, "rgb(138, 90, 5)");
        assert.equal(resolved.conflictBackground, "rgb(255, 240, 204)");
        assert.equal(resolved.conflictBorder, "rgb(138, 90, 5)");
        assert.equal(resolved.ledgerBackground, "rgb(255, 252, 244)");
        assert.equal(resolved.ledgerBorder, "rgb(212, 204, 186)");
        assert.equal(resolved.ledgerRadius, "6px");
        await page.getByTestId("clue-panel-close").click();
        await advance(page);

        await page.locator('button[aria-label="Map settings"]').click();
        await page.getByTestId("settings-panel").waitFor();
        assert.equal(
            await page.getByTestId("settings-map-style").inputValue(),
            "dark"
        );
        assert.equal(
            await page.getByLabel("Dark Mode").isChecked(),
            false
        );
        assert.equal(
            await page.evaluate(() => {
                const raw = localStorage.getItem("jetlag-helper-preferences");
                return raw ? JSON.parse(raw) : null;
            }).then((stored) => stored?.mapStyle),
            "dark"
        );
        assert.equal(
            await page.evaluate(() => {
                const raw = localStorage.getItem("jetlag-helper-preferences");
                return raw ? JSON.parse(raw) : null;
            }).then((stored) => stored?.isDarkMode),
            false
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Hider routes keep the legacy charcoal theme, tokens and shared input styles", {
    timeout: 60_000,
}, async () => {
    const question = landmarkMatchingQuestion("design-f-hider-scope", {
        landmark: undefined,
        revision: null,
    });
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        url: questionLink(question),
        geolocation: { mode: "delayed", point: CHINESE_HOSPITAL_PIN },
    });
    const page = device.page;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await page.locator('[data-testid="hider-confirm-pin"]').waitFor();
        await page.getByTestId("hider-confirm-pin").click();
        await page.locator('[data-testid="hider-answer-keep"]').waitFor();
        const hider = await page.evaluate(() => {
            const root = document.documentElement;
            const rootStyle = getComputedStyle(root);
            const bodyStyle = getComputedStyle(document.body);
            const panel = document.querySelector<HTMLElement>('[data-panel-view="hider"]');
            const button = document.querySelector<HTMLElement>('[data-testid="hider-answer-keep"]');
            const panelStyle = panel ? getComputedStyle(panel) : null;
            const buttonStyle = button ? getComputedStyle(button) : null;
            return {
                surface: root.dataset.surface ?? null,
                legacySolid: rootStyle.getPropertyValue("--seeker-solid").trim().toLowerCase(),
                legacyInk: rootStyle.getPropertyValue("--seeker-ink").trim().toLowerCase(),
                legacyRadius: rootStyle.getPropertyValue("--seeker-radius").trim(),
                fPaper: rootStyle.getPropertyValue("--f-paper").trim(),
                bodyBackground: bodyStyle.backgroundColor,
                bodyColor: bodyStyle.color,
                colorScheme: bodyStyle.colorScheme,
                panelBackground: panelStyle?.backgroundColor ?? "",
                panelColor: panelStyle?.color ?? "",
                panelBorder: panelStyle?.borderTopColor ?? "",
                buttonBackground: buttonStyle?.backgroundColor ?? "",
                buttonBorder: buttonStyle?.borderTopColor ?? "",
                buttonColor: buttonStyle?.color ?? "",
                buttonRadius: buttonStyle?.borderRadius ?? "",
                buttonFont: buttonStyle?.fontFamily ?? "",
                buttonMinHeight: buttonStyle?.minHeight ?? "",
            };
        });
        assert.equal(hider.surface, null);
        assert.equal(hider.fPaper, "");
        assert.equal(hider.legacySolid, "#141915");
        assert.equal(hider.legacyInk, "#f2efe4");
        assert.equal(hider.legacyRadius, "6px");
        assert.equal(hider.bodyBackground, "rgb(20, 25, 21)");
        assert.equal(hider.bodyColor, "rgb(242, 239, 228)");
        assert.equal(hider.colorScheme, "dark");
        assert.equal(hider.panelBackground, "rgb(20, 25, 21)");
        assert.equal(hider.panelColor, "rgb(242, 239, 228)");
        assert.equal(hider.panelBorder, "rgba(242, 239, 228, 0.34)");
        assert.equal(hider.buttonBackground, "rgba(242, 239, 228, 0.14)");
        assert.equal(hider.buttonBorder, "rgba(242, 239, 228, 0.34)");
        assert.equal(hider.buttonColor, "rgb(242, 239, 228)");
        assert.equal(hider.buttonRadius, "6px");
        assert.match(hider.buttonFont, /system-ui/);
        assert.equal(hider.buttonMinHeight, "44px");

        // The Hider placement action still receives the legacy visible focus ring.
        const focusedId = await tabToTestId(page, ["hider-answer-keep"]);
        const focus = await page.evaluate(() => {
            const active = document.activeElement;
            if (!(active instanceof HTMLElement)) return null;
            const style = getComputedStyle(active);
            return {
                id: active.getAttribute("data-testid"),
                style: style.outlineStyle,
                width: style.outlineWidth,
            };
        });
        assert.ok(focus);
        assert.equal(focus!.id, focusedId);
        assert.notEqual(focus!.style, "none");
        assert.notEqual(focus!.width, "0px");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Settings toggles the Seeker appearance immediately and remembers it independently of the map", {
    timeout: 60_000,
}, async () => {
    const { page, context, browser } = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const settings = page.getByRole("button", { name: "Map settings" });
    const darkMode = page.getByLabel("Dark Mode");
    const map = page.locator("[data-map-style]");
    const appearance = () => page.getByTestId("clue-panel-body").evaluate((panel) => ({
        background: getComputedStyle(panel).backgroundColor,
        scheme: getComputedStyle(panel).colorScheme,
    }));
    try {
        await settings.click();
        const mapStyle = await map.getAttribute("data-map-style");
        const light = await appearance();
        assert.equal(light.scheme, "light");

        await darkMode.check();
        const dark = await appearance();
        assert.notEqual(dark.background, light.background);
        assert.equal(dark.scheme, "dark");
        assert.equal(await map.getAttribute("data-map-style"), mapStyle);

        await page.getByTestId("settings-clear-data").click();
        assert.equal(
            await page.getByRole("dialog").evaluate((panel) => getComputedStyle(panel).backgroundColor),
            "rgb(34, 49, 57)"
        );
        await page.getByTestId("clear-data-cancel").click();

        await page.clock.runFor(1_100);
        await page.reload();
        await settings.click();
        assert.equal(await darkMode.isChecked(), true);
        assert.deepEqual(await appearance(), dark);

        await darkMode.uncheck();
        assert.deepEqual(await appearance(), light);
        assert.equal(await map.getAttribute("data-map-style"), mapStyle);
    } finally {
        await context.close();
        await browser.close();
    }
});
