import { describe, expect, test } from 'bun:test';

import type { Theme } from '@earendil-works/pi-coding-agent';

import { DEFAULT_SETTINGS, type Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import type { ConfigHost, ViewId } from '../types';

import { ItemsEditorView } from './ItemsEditorView';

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
const LEFT = '\x1b[D';
const ENTER = '\r';
const ESC = '\x1b';

interface Harness {
    host: ConfigHost;
    nav: ViewId[];
    widgets: () => WidgetItem[];
}

function makeHost(lineWidgets: WidgetItem[], overrides: Partial<Settings> = {}): Harness {
    let settings: Settings = structuredClone({ ...DEFAULT_SETTINGS, ...overrides, lines: [lineWidgets] });
    const nav: ViewId[] = [];
    const host: ConfigHost = {
        theme,
        getSettings: () => settings,
        setSettings: (next) => { settings = next; },
        getSelectedLine: () => 0,
        setSelectedLine: () => {},
        navigate: (view) => { nav.push(view); },
        getMenuSelection: () => 0,
        setMenuSelection: () => {},
        requestRender: () => {},
        flash: () => {},
        hasChanges: () => false,
        isPreviewTruncated: () => false,
        saveAndExit: () => {},
        exit: () => {}
    };
    return { host, nav, widgets: () => settings.lines[0] ?? [] };
}

function widget(id: string, type: string, extra: Partial<WidgetItem> = {}): WidgetItem {
    return { id, type, ...extra };
}

function type(chars: string, view: ItemsEditorView): void {
    for (const ch of chars) {
        view.handleInput(ch);
    }
}

describe('ItemsEditorView rendering', () => {
    test('lists widgets with markers, separator label, and help text', () => {
        const { host } = makeHost([widget('1', 'model'), widget('2', 'separator'), widget('3', 'git-branch')]);
        const out = new ItemsEditorView(host).render(80).join('\n');

        expect(out).toContain('Edit Line 1');
        expect(out).toContain('▶ 1.');
        expect(out).toContain('2. Separator |');
        expect(out).toContain('↑↓ select');
        expect(out).toContain('ESC back');
    });

    test('empty line shows the add hint', () => {
        const { host } = makeHost([]);
        const out = new ItemsEditorView(host).render(80).join('\n');
        expect(out).toContain("No widgets. Press 'a' to add one.");
    });
});

describe('ItemsEditorView navigation', () => {
    test('down moves the selection and wraps', () => {
        const { host } = makeHost([widget('1', 'model'), widget('2', 'git-branch')]);
        const view = new ItemsEditorView(host);
        view.handleInput(DOWN);
        expect(view.render(80).join('\n')).toContain('▶ 2.');
        view.handleInput(DOWN); // wraps back to first
        expect(view.render(80).join('\n')).toContain('▶ 1.');
    });

    test('ESC returns to the line selector', () => {
        const { host, nav } = makeHost([widget('1', 'model')]);
        new ItemsEditorView(host).handleInput(ESC);
        expect(nav).toContain('lines');
    });
});

describe('ItemsEditorView structural edits', () => {
    test('(d) deletes the selected widget and clamps selection', () => {
        const { host, widgets } = makeHost([widget('1', 'model'), widget('2', 'git-branch')]);
        new ItemsEditorView(host).handleInput('d');
        expect(widgets().map((w) => w.id)).toEqual(['2']);
    });

    test('(k) clones the selected widget with a fresh id', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        new ItemsEditorView(host).handleInput('k');
        const result = widgets();
        expect(result.length).toBe(2);
        expect(result[0]?.type).toBe('model');
        expect(result[1]?.type).toBe('model');
        expect(result[1]?.id).not.toBe(result[0]?.id);
    });

    test('(c) then confirm clears the line', () => {
        const { host, widgets } = makeHost([widget('1', 'model'), widget('2', 'git-branch')]);
        const view = new ItemsEditorView(host);
        view.handleInput('c');
        expect(view.render(80).join('\n')).toContain('Confirm Clear Line');
        view.handleInput(ENTER); // Yes
        expect(widgets()).toEqual([]);
    });

    test('(c) then ESC cancels the clear', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        const view = new ItemsEditorView(host);
        view.handleInput('c');
        view.handleInput(ESC);
        expect(widgets().length).toBe(1);
    });

    test('move mode swaps widgets with the arrows', () => {
        const { host, widgets } = makeHost([widget('1', 'model'), widget('2', 'git-branch')]);
        const view = new ItemsEditorView(host);
        view.handleInput(ENTER); // enter move mode on index 0
        view.handleInput(DOWN); // swap 0 <-> 1
        expect(widgets().map((w) => w.id)).toEqual(['2', '1']);
    });
});

describe('ItemsEditorView per-widget toggles', () => {
    test('Space cycles the separator character', () => {
        const { host, widgets } = makeHost([widget('1', 'separator')]);
        const view = new ItemsEditorView(host);
        view.handleInput(' ');
        expect(widgets()[0]?.character).toBe('-');
        view.handleInput(' ');
        expect(widgets()[0]?.character).toBe(',');
    });

    test('(r) toggles raw value for a supporting widget', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        const view = new ItemsEditorView(host);
        view.handleInput('r');
        expect(widgets()[0]?.rawValue).toBe(true);
        view.handleInput('r');
        expect(widgets()[0]?.rawValue).toBe(false);
    });

    test('(m) cycles merge undefined -> true -> no-padding -> undefined', () => {
        const { host, widgets } = makeHost([widget('1', 'model'), widget('2', 'git-branch')]);
        const view = new ItemsEditorView(host);
        view.handleInput('m');
        expect(widgets()[0]?.merge).toBe(true);
        view.handleInput('m');
        expect(widgets()[0]?.merge).toBe('no-padding');
        view.handleInput('m');
        expect(widgets()[0]?.merge).toBeUndefined();
    });

    test('(m) is a no-op on the last widget', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        new ItemsEditorView(host).handleInput('m');
        expect(widgets()[0]?.merge).toBeUndefined();
    });

    test('a widget custom keybind resolves inline (git-branch link toggle)', () => {
        const { host, widgets } = makeHost([widget('1', 'git-branch')]);
        new ItemsEditorView(host).handleInput('l');
        expect(widgets()[0]?.metadata?.linkToRepo).toBe('true');
    });
});

describe('ItemsEditorView widget picker', () => {
    test('(a) then search + Enter inserts the matched widget after the selection', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        const view = new ItemsEditorView(host);
        view.handleInput('a'); // open add picker
        expect(view.render(80).join('\n')).toContain('[ADD WIDGET]');
        type('flex', view); // top-level search across all widgets
        view.handleInput(ENTER); // apply top match
        expect(widgets().map((w) => w.type)).toEqual(['model', 'flex-separator']);
    });

    test('LEFT opens the change picker and replaces the widget type', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        const view = new ItemsEditorView(host);
        view.handleInput(LEFT);
        expect(view.render(80).join('\n')).toContain('[CHANGE WIDGET TYPE]');
        type('flex', view);
        view.handleInput(ENTER);
        expect(widgets().length).toBe(1);
        expect(widgets()[0]?.type).toBe('flex-separator');
    });

    test('category -> widget drill-down applies the first widget', () => {
        const { host, widgets } = makeHost([]);
        const view = new ItemsEditorView(host);
        view.handleInput('a'); // picker, category level (All)
        view.handleInput(ENTER); // All -> widget level
        view.handleInput(ENTER); // apply first widget
        expect(widgets().length).toBe(1);
        expect(widgets()[0]?.type).toBe('cache-hit-rate');
    });

    test('ESC at the category level closes the picker', () => {
        const { host } = makeHost([widget('1', 'model')]);
        const view = new ItemsEditorView(host);
        view.handleInput('a');
        expect(view.render(80).join('\n')).toContain('[ADD WIDGET]');
        view.handleInput(ESC);
        expect(view.render(80).join('\n')).not.toContain('[ADD WIDGET]');
    });
});
