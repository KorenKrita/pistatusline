import { describe, expect, test } from 'bun:test';

import type { Theme } from '@earendil-works/pi-coding-agent';

import { DEFAULT_SETTINGS, type Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import type { ConfigHost, ViewId } from '../types';

import { LineSelectorView } from './LineSelectorView';

/** Identity theme so assertions can match on plain (unstyled) text. */
const theme = {
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
    italic: (text: string) => text,
    underline: (text: string) => text
} as unknown as Theme;

const UP = '\x1b[A';
const DOWN = '\x1b[B';
const ENTER = '\r';
const ESC = '\x1b';

interface Harness {
    host: ConfigHost;
    nav: ViewId[];
    lines: () => WidgetItem[][];
    selectedLine: () => number;
}

function makeHost(lines: WidgetItem[][], overrides: Partial<Settings> = {}): Harness {
    let settings: Settings = structuredClone({ ...DEFAULT_SETTINGS, ...overrides, lines });
    let selectedLine = 0;
    const menuSelections = new Map<string, number>();
    const nav: ViewId[] = [];

    const host: ConfigHost = {
        theme,
        getSettings: () => settings,
        setSettings: (next) => { settings = next; },
        getSelectedLine: () => selectedLine,
        setSelectedLine: (line) => { selectedLine = line; },
        navigate: (view) => { nav.push(view); },
        getMenuSelection: (key) => menuSelections.get(key) ?? 0,
        setMenuSelection: (key, index) => { menuSelections.set(key, index); },
        requestRender: () => {},
        flash: () => {},
        hasChanges: () => false,
        isPreviewTruncated: () => false,
        saveAndExit: () => {},
        exit: () => {}
    };

    return { host, nav, lines: () => settings.lines, selectedLine: () => selectedLine };
}

function widget(id: string, type = 'model'): WidgetItem {
    return { id, type };
}

describe('LineSelectorView rendering', () => {
    test('lists each line with its widget count', () => {
        const { host } = makeHost([[widget('1'), widget('2')], []]);
        const out = new LineSelectorView(host, 'edit').render(60).join('\n');

        expect(out).toContain('☰ Line 1 (2 widgets)');
        expect(out).toContain('☰ Line 2 (empty)');
        expect(out).toContain('to append new line');
    });

    test('singular widget count and no delete/move hint with one line', () => {
        const { host } = makeHost([[widget('1')]]);
        const out = new LineSelectorView(host, 'edit').render(60).join('\n');

        expect(out).toContain('☰ Line 1 (1 widget)');
        expect(out).not.toContain('to delete line');
    });
});

describe('LineSelectorView editing', () => {
    test('(a) appends an empty line and selects it', () => {
        const { host, lines } = makeHost([[widget('1')]]);
        const view = new LineSelectorView(host, 'edit');
        view.handleInput('a');
        expect(lines().length).toBe(2);
        expect(lines()[1]).toEqual([]);
    });

    test('(d) then confirm deletes the selected line and clamps selection', () => {
        const { host, lines } = makeHost([[widget('a')], [widget('b')], [widget('c')]]);
        const view = new LineSelectorView(host, 'edit');
        view.handleInput('d'); // opens confirm (Yes highlighted)
        view.handleInput(ENTER); // Yes
        expect(lines().length).toBe(2);
        expect(lines()[0]?.[0]?.id).toBe('b');
    });

    test('(d) then ESC cancels the delete', () => {
        const { host, lines } = makeHost([[widget('a')], [widget('b')]]);
        const view = new LineSelectorView(host, 'edit');
        view.handleInput('d');
        view.handleInput(ESC);
        expect(lines().length).toBe(2);
    });

    test('delete is blocked when only one line remains', () => {
        const { host, lines } = makeHost([[widget('a')]]);
        const view = new LineSelectorView(host, 'edit');
        view.handleInput('d');
        view.handleInput(ENTER); // no confirm active -> this selects line 0 instead
        expect(lines().length).toBe(1);
    });

    test('(m) move mode swaps lines with the arrows', () => {
        const { host, lines } = makeHost([[widget('a')], [widget('b')], [widget('c')]]);
        const view = new LineSelectorView(host, 'edit');
        view.handleInput('m'); // move mode, line 0 selected
        view.handleInput(DOWN); // swap line 0 <-> line 1
        expect(lines()[0]?.[0]?.id).toBe('b');
        expect(lines()[1]?.[0]?.id).toBe('a');
        view.handleInput(ENTER); // exit move mode
        expect(new LineSelectorView(host, 'edit').render(60).join('\n')).not.toContain('[MOVE MODE]');
    });

    test('move mode wraps up from the first line to the last', () => {
        const { host, lines } = makeHost([[widget('a')], [widget('b')], [widget('c')]]);
        const view = new LineSelectorView(host, 'edit');
        view.handleInput('m');
        view.handleInput(UP); // line 0 swaps with last line
        expect(lines()[0]?.[0]?.id).toBe('c');
        expect(lines()[2]?.[0]?.id).toBe('a');
    });
});

describe('LineSelectorView navigation', () => {
    test('selecting a line in edit mode navigates to items with that line', () => {
        const { host, nav, selectedLine } = makeHost([[widget('1')], [widget('2')]]);
        const view = new LineSelectorView(host, 'edit');
        view.handleInput(DOWN); // select line 1
        view.handleInput(ENTER);
        expect(selectedLine()).toBe(1);
        expect(nav).toContain('items');
    });

    test('selecting a line in colors mode navigates to colors', () => {
        const { host, nav } = makeHost([[widget('1')]]);
        const view = new LineSelectorView(host, 'colors');
        view.handleInput(ENTER);
        expect(nav).toContain('colors');
    });

    test('ESC returns to the main menu', () => {
        const { host, nav } = makeHost([[widget('1')]]);
        new LineSelectorView(host, 'edit').handleInput(ESC);
        expect(nav).toContain('main');
    });
});

describe('LineSelectorView colors mode', () => {
    test('is read-only: (a) does not append a line', () => {
        const { host, lines } = makeHost([[widget('1')], [widget('2')]]);
        new LineSelectorView(host, 'colors').handleInput('a');
        expect(lines().length).toBe(2);
    });

    test('blocks with a warning when a Powerline theme manages colours', () => {
        const { host, nav } = makeHost([[widget('1')]], {
            powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true, theme: 'nord' }
        });
        const view = new LineSelectorView(host, 'colors');
        expect(view.render(60).join('\n')).toContain('managed by the Powerline theme: Nord');
        view.handleInput('x'); // any key
        expect(nav).toContain('main');
    });

    test('custom Powerline theme is not treated as theme-managed', () => {
        const { host } = makeHost([[widget('1')]], {
            powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true, theme: 'custom' }
        });
        const out = new LineSelectorView(host, 'colors').render(60).join('\n');
        expect(out).not.toContain('managed by the Powerline theme');
        expect(out).toContain('☰ Line 1');
    });
});
