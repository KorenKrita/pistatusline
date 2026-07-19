import { describe, expect, test } from 'bun:test';

import type { Theme } from '@earendil-works/pi-coding-agent';

import type { ColorLevel } from '../../types/ColorLevel';
import { DEFAULT_SETTINGS, type Settings } from '../../types/Settings';
import type { ConfigHost, ViewId } from '../types';

import { getColorLevelLabel, getNextColorLevel, TerminalOptionsView } from './TerminalOptionsView';

/** Identity theme so assertions can match on plain (unstyled) text. */
const theme = {
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
    italic: (text: string) => text,
    underline: (text: string) => text
} as unknown as Theme;

const DOWN = '\x1b[B';
const ENTER = '\r';
const ESC = '\x1b';
const W = 80;

interface Harness {
    host: ConfigHost;
    nav: ViewId[];
    settings: () => Settings;
}

function makeHost(settingsOverrides: Partial<Settings> = {}): Harness {
    let settings: Settings = structuredClone({ ...DEFAULT_SETTINGS, ...settingsOverrides });
    const nav: ViewId[] = [];
    let menuSelection = 0;
    const host: ConfigHost = {
        theme,
        getSettings: () => settings,
        setSettings: (next) => { settings = next; },
        getSelectedLine: () => 0,
        setSelectedLine: () => {},
        navigate: (view) => { nav.push(view); },
        getMenuSelection: () => menuSelection,
        setMenuSelection: (_key, index) => { menuSelection = index; },
        requestRender: () => {},
        flash: () => {},
        hasChanges: () => false,
        isPreviewTruncated: () => false,
        saveAndExit: () => {},
        exit: () => {}
    };
    return { host, nav, settings: () => settings };
}

function draw(view: { render(width: number): string[] }): string {
    return view.render(W).join('\n');
}

describe('getNextColorLevel', () => {
    test('cycles 0 → 1 → 2 → 3 → 0', () => {
        const seen: ColorLevel[] = [];
        let level: ColorLevel = 0;
        for (let i = 0; i < 5; i++) {
            seen.push(level);
            level = getNextColorLevel(level);
        }
        expect(seen).toEqual([0, 1, 2, 3, 0]);
    });
});

describe('getColorLevelLabel', () => {
    test('maps each level to its display name', () => {
        expect(getColorLevelLabel(0)).toBe('No Color');
        expect(getColorLevelLabel(1)).toBe('Basic');
        expect(getColorLevelLabel(2)).toBe('256 Color (default)');
        expect(getColorLevelLabel(3)).toBe('Truecolor');
    });
});

describe('TerminalOptionsView', () => {
    test('renders the title, subtitle, and both entries with the current level', () => {
        const { host } = makeHost({ colorLevel: 2 });
        const out = draw(new TerminalOptionsView(host));
        expect(out).toContain('Terminal Options');
        expect(out).toContain('Configure terminal-specific settings for optimal display');
        expect(out).toContain('Terminal Width');
        expect(out).toContain('Color Level');
        expect(out).toContain('256 Color (default)'); // colorLevel 2 sublabel
    });

    test('selecting Terminal Width opens the width screen', () => {
        const { host, nav } = makeHost();
        const view = new TerminalOptionsView(host);
        view.handleInput(ENTER); // cursor starts on "Terminal Width"
        expect(nav).toContain('terminalWidth');
    });

    test('selecting Color Level cycles the level in place and updates the sublabel', () => {
        const { host, settings } = makeHost({ colorLevel: 2 });
        const view = new TerminalOptionsView(host);
        view.handleInput(DOWN); // move to "Color Level"
        view.handleInput(ENTER); // 2 → 3
        expect(settings().colorLevel).toBe(3);
        expect(draw(view)).toContain('Truecolor');
    });

    test('cycling wraps from Truecolor back to No Color', () => {
        const { host, settings } = makeHost({ colorLevel: 3 });
        const view = new TerminalOptionsView(host);
        view.handleInput(DOWN);
        view.handleInput(ENTER); // 3 → 0
        expect(settings().colorLevel).toBe(0);
        expect(draw(view)).toContain('No Color');
    });

    test('ESC returns to the main menu', () => {
        const { host, nav } = makeHost();
        const view = new TerminalOptionsView(host);
        view.handleInput(ESC);
        expect(nav).toContain('main');
    });
});
