import { describe, expect, test } from 'bun:test';

import { DEFAULT_SETTINGS } from '../types/Settings';
import type { Settings } from '../types/Settings';

import { getDefaultPowerlineTheme, getPowerlineTheme } from './colors';
import { applyCustomPowerlineTheme, buildEnabledPowerlineSettings } from './powerline-settings';

function baseSettings(): Settings {
    return structuredClone(DEFAULT_SETTINGS);
}

describe('buildEnabledPowerlineSettings', () => {
    test('enables powerline and applies a single-space default padding', () => {
        const result = buildEnabledPowerlineSettings(baseSettings(), false);
        expect(result.powerline.enabled).toBe(true);
        expect(result.defaultPadding).toBe(' ');
    });

    test('resolves an unset/custom theme to the default preset', () => {
        const noTheme = baseSettings();
        noTheme.powerline.theme = undefined;
        expect(buildEnabledPowerlineSettings(noTheme, false).powerline.theme).toBe(getDefaultPowerlineTheme());

        const custom = baseSettings();
        custom.powerline.theme = 'custom';
        expect(buildEnabledPowerlineSettings(custom, false).powerline.theme).toBe(getDefaultPowerlineTheme());
    });

    test('keeps a concrete theme untouched', () => {
        const settings = baseSettings();
        settings.powerline.theme = 'nord';
        expect(buildEnabledPowerlineSettings(settings, false).powerline.theme).toBe('nord');
    });

    test('strips manual separators only when asked, preserving other widgets and flex separators', () => {
        const settings = baseSettings();
        settings.lines = [[
            { id: 'a', type: 'model' },
            { id: 'b', type: 'separator' },
            { id: 'c', type: 'flex-separator' },
            { id: 'd', type: 'git-branch' }
        ]];

        const kept = buildEnabledPowerlineSettings(settings, false);
        expect(kept.lines[0]?.map((w) => w.type)).toEqual(['model', 'separator', 'flex-separator', 'git-branch']);

        const stripped = buildEnabledPowerlineSettings(settings, true);
        expect(stripped.lines[0]?.map((w) => w.type)).toEqual(['model', 'flex-separator', 'git-branch']);
    });
});

describe('applyCustomPowerlineTheme', () => {
    test('returns null for the custom theme and unknown themes', () => {
        expect(applyCustomPowerlineTheme(baseSettings(), 'custom')).toBeNull();
        expect(applyCustomPowerlineTheme(baseSettings(), 'does-not-exist')).toBeNull();
    });

    test('copies theme colours onto colourable widgets and switches to custom mode', () => {
        const settings = baseSettings();
        settings.colorLevel = 2; // ansi256
        settings.lines = [[
            { id: 'a', type: 'model' },
            { id: 'b', type: 'separator' },
            { id: 'c', type: 'git-branch' }
        ]];

        const themeColors = getPowerlineTheme('nord-aurora')?.[2];
        expect(themeColors).toBeDefined();

        const result = applyCustomPowerlineTheme(settings, 'nord-aurora');
        expect(result).not.toBeNull();
        expect(result?.powerline.theme).toBe('custom');

        const line = result?.lines[0] ?? [];
        // Separator is skipped and keeps no colour.
        expect(line[1]?.color).toBeUndefined();
        // Colourable widgets get sequential theme colours.
        expect(line[0]?.color).toBe(themeColors?.fg[0]);
        expect(line[0]?.backgroundColor).toBe(themeColors?.bg[0]);
        expect(line[2]?.color).toBe(themeColors?.fg[1 % (themeColors?.fg.length ?? 1)]);
    });
});
