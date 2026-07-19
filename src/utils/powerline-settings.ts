import { getColorLevelString } from '../types/ColorLevel';
import type { Settings } from '../types/Settings';

import { getDefaultPowerlineTheme, getPowerlineTheme } from './colors';

/** When enabling Powerline with no (or a custom) theme, fall back to the default preset. */
function resolveEnabledPowerlineTheme(theme: string | undefined): string {
    if (!theme || theme === 'custom') {
        return getDefaultPowerlineTheme();
    }

    return theme;
}

/**
 * Build the settings that result from enabling Powerline mode. Ported from
 * ccstatusline's `buildEnabledPowerlineSettings`: manual `separator` widgets are
 * incompatible with Powerline and optionally stripped, a concrete theme is
 * chosen, and a single-space default padding is applied.
 */
export function buildEnabledPowerlineSettings(settings: Settings, removeManualSeparators: boolean): Settings {
    const powerlineConfig = settings.powerline;
    const lines = removeManualSeparators
        ? settings.lines.map((line) => line.filter((item) => item.type !== 'separator'))
        : settings.lines;

    return {
        ...settings,
        powerline: {
            ...powerlineConfig,
            enabled: true,
            theme: resolveEnabledPowerlineTheme(powerlineConfig.theme),
            // Separators are initialized by schema defaults; preserve existing values.
            separators: powerlineConfig.separators,
            separatorInvertBackground: powerlineConfig.separatorInvertBackground
        },
        defaultPadding: ' ',
        lines
    };
}

/**
 * Copy a built-in Powerline theme's colours onto every colourable widget and
 * switch to `custom` theme mode, or return `null` when the theme has no colours
 * for the active colour level. Ported from ccstatusline's
 * `applyCustomPowerlineTheme` (PowerlineThemeSelector).
 */
export function applyCustomPowerlineTheme(settings: Settings, themeName: string): Settings | null {
    const theme = getPowerlineTheme(themeName);
    if (!theme || themeName === 'custom') {
        return null;
    }

    const colorLevel = getColorLevelString(settings.colorLevel);
    const colorLevelKey = colorLevel === 'ansi16' ? '1' : colorLevel === 'ansi256' ? '2' : '3';
    const themeColors = theme[colorLevelKey];
    if (!themeColors) {
        return null;
    }

    const lines = settings.lines.map((line) => {
        let widgetColorIndex = 0;

        return line.map((widget) => {
            if (widget.type === 'separator' || widget.type === 'flex-separator') {
                return widget;
            }

            const fgColor = themeColors.fg[widgetColorIndex % themeColors.fg.length];
            const bgColor = themeColors.bg[widgetColorIndex % themeColors.bg.length];
            widgetColorIndex++;

            return {
                ...widget,
                color: fgColor,
                backgroundColor: bgColor
            };
        });
    });

    return {
        ...settings,
        powerline: {
            ...settings.powerline,
            theme: 'custom'
        },
        lines
    };
}
