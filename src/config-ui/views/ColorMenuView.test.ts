import { describe, expect, test } from 'bun:test';

import type { Theme } from '@earendil-works/pi-coding-agent';

import { DEFAULT_SETTINGS, type Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import type { ConfigHost, ViewId } from '../types';

import { ColorMenuView } from './ColorMenuView';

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
const RIGHT = '\x1b[C';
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

function type(chars: string, view: ColorMenuView): void {
    for (const ch of chars) {
        view.handleInput(ch);
    }
}

describe('ColorMenuView rendering', () => {
    test('shows title, colored widget rows, help text, and Back', () => {
        const { host } = makeHost([widget('1', 'model'), widget('2', 'git-branch')]);
        const out = new ColorMenuView(host).render(80).join('\n');

        expect(out).toContain('Configure Colors - Line 1');
        expect(out).toContain('▶  1: Model');
        expect(out).toContain('2: Git Branch');
        expect(out).toContain('↑↓ to select, ←→ to cycle foreground');
        expect(out).toContain('← Back');
        expect(out).toContain('Current foreground');
    });

    test('empty line shows the no-colorable-widgets screen', () => {
        const { host } = makeHost([]);
        const out = new ColorMenuView(host).render(80).join('\n');
        expect(out).toContain('No colorable widgets in the status line.');
    });

    test('separators are hidden until (s) reveals them', () => {
        const { host } = makeHost([widget('1', 'model'), widget('2', 'separator')]);
        const view = new ColorMenuView(host);
        expect(view.render(80).join('\n')).not.toContain('Separator:');
        view.handleInput('s');
        expect(view.render(80).join('\n')).toContain('Separator:');
    });
});

describe('ColorMenuView navigation', () => {
    test('down moves through widgets to Back then wraps to the first', () => {
        const { host } = makeHost([widget('1', 'model'), widget('2', 'git-branch')]);
        const view = new ColorMenuView(host);
        view.handleInput(DOWN);
        expect(view.render(80).join('\n')).toContain('▶  2: Git Branch');
        view.handleInput(DOWN); // Back row
        expect(view.render(80).join('\n')).toContain('▶  ← Back');
        view.handleInput(DOWN); // wraps to first
        expect(view.render(80).join('\n')).toContain('▶  1: Model');
    });

    test('Enter on Back returns to the color line selector', () => {
        const { host, nav } = makeHost([widget('1', 'model')]);
        const view = new ColorMenuView(host);
        view.handleInput(UP); // from first widget, wrap up to Back
        view.handleInput(ENTER);
        expect(nav).toContain('colorLines');
    });

    test('ESC returns to the color line selector', () => {
        const { host, nav } = makeHost([widget('1', 'model')]);
        new ColorMenuView(host).handleInput(ESC);
        expect(nav).toContain('colorLines');
    });

    test('no-colorable screen returns on any key', () => {
        const { host, nav } = makeHost([]);
        new ColorMenuView(host).handleInput('x');
        expect(nav).toContain('colorLines');
    });
});

describe('ColorMenuView color cycling', () => {
    test('RIGHT cycles the foreground color forward', () => {
        const { host, widgets } = makeHost([widget('1', 'model', { color: 'red' })]);
        new ColorMenuView(host).handleInput(RIGHT);
        expect(widgets()[0]?.color).toBe('green');
    });

    test('LEFT cycles the foreground color backward', () => {
        const { host, widgets } = makeHost([widget('1', 'model', { color: 'red' })]);
        new ColorMenuView(host).handleInput(LEFT);
        expect(widgets()[0]?.color).toBe('black');
    });

    test('(f) switches to background mode and cycles background colors', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        const view = new ColorMenuView(host);
        view.handleInput('f');
        expect(view.render(80).join('\n')).toContain('[Background Mode]');
        expect(view.render(80).join('\n')).toContain('cycle background');
        view.handleInput(RIGHT);
        expect(widgets()[0]?.backgroundColor).toBe('bgBlack');
    });

    test('ESC exits background mode before leaving the screen', () => {
        const { host, nav } = makeHost([widget('1', 'model')]);
        const view = new ColorMenuView(host);
        view.handleInput('f');
        view.handleInput(ESC); // exits background mode, stays
        expect(view.render(80).join('\n')).not.toContain('[Background Mode]');
        expect(nav).not.toContain('colorLines');
        view.handleInput(ESC); // now leaves
        expect(nav).toContain('colorLines');
    });
});

describe('ColorMenuView style toggles', () => {
    test('(b) toggles bold on the selected widget', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        const view = new ColorMenuView(host);
        view.handleInput('b');
        expect(widgets()[0]?.bold).toBe(true);
        view.handleInput('b');
        expect(widgets()[0]?.bold).toBe(false);
    });

    test('(d) cycles dim off -> whole -> parens -> off', () => {
        const { host, widgets } = makeHost([widget('1', 'model')]);
        const view = new ColorMenuView(host);
        view.handleInput('d');
        expect(widgets()[0]?.dim).toBe(true);
        view.handleInput('d');
        expect(widgets()[0]?.dim).toBe('parens');
        view.handleInput('d');
        expect(widgets()[0]?.dim).toBeUndefined();
    });

    test('(r) resets styling on the selected widget only', () => {
        const { host, widgets } = makeHost([
            widget('1', 'model', { color: 'red', bold: true }),
            widget('2', 'git-branch', { color: 'blue' })
        ]);
        new ColorMenuView(host).handleInput('r');
        expect(widgets()[0]).toEqual({ id: '1', type: 'model' });
        expect(widgets()[1]?.color).toBe('blue');
    });

    test('(c) then confirm clears styling on every widget', () => {
        const { host, widgets } = makeHost([
            widget('1', 'model', { color: 'red', bold: true }),
            widget('2', 'git-branch', { color: 'blue' })
        ]);
        const view = new ColorMenuView(host);
        view.handleInput('c');
        expect(view.render(80).join('\n')).toContain('Confirm Clear All Colors');
        view.handleInput(ENTER); // Yes
        expect(widgets()[0]).toEqual({ id: '1', type: 'model' });
        expect(widgets()[1]).toEqual({ id: '2', type: 'git-branch' });
    });
});

describe('ColorMenuView direct color entry', () => {
    test('(a) enters ANSI-256 input and applies the typed code (256-color level)', () => {
        const { host, widgets } = makeHost([widget('1', 'model')], { colorLevel: 2 });
        const view = new ColorMenuView(host);
        view.handleInput('a');
        expect(view.render(80).join('\n')).toContain('Enter ANSI 256 color code');
        type('123', view);
        view.handleInput(ENTER);
        expect(widgets()[0]?.color).toBe('ansi256:123');
    });

    test('(h) enters hex input and applies the typed color (truecolor level)', () => {
        const { host, widgets } = makeHost([widget('1', 'model')], { colorLevel: 3 });
        const view = new ColorMenuView(host);
        view.handleInput('h');
        expect(view.render(80).join('\n')).toContain('Enter 6-digit hex color code');
        type('ff0000', view);
        view.handleInput(ENTER);
        expect(widgets()[0]?.color).toBe('hex:FF0000');
    });

    test('(h) is a no-op when the color level is not truecolor', () => {
        const { host } = makeHost([widget('1', 'model')], { colorLevel: 2 });
        const view = new ColorMenuView(host);
        view.handleInput('h');
        expect(view.render(80).join('\n')).not.toContain('Enter 6-digit hex');
    });

    test('(g) enters gradient mode and applies a preset gradient', () => {
        const { host, widgets } = makeHost([widget('1', 'model')], { colorLevel: 3 });
        const view = new ColorMenuView(host);
        view.handleInput('g');
        expect(view.render(80).join('\n')).toContain('Select Gradient');
        view.handleInput(ENTER); // apply first preset
        expect(widgets()[0]?.color).toMatch(/^gradient:/);
    });
});
