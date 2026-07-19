import { describe, expect, test } from 'bun:test';

import type { Theme } from '@earendil-works/pi-coding-agent';

import { DEFAULT_SETTINGS, type Settings } from '../../types/Settings';
import type { ConfigHost, ViewId } from '../types';

import { GlobalOverridesView } from './GlobalOverridesView';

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
const BACKSPACE = '\x7f';
const W = 80;

interface Harness {
    host: ConfigHost;
    nav: ViewId[];
    settings: () => Settings;
}

function makeHost(settingsOverrides: Partial<Settings> = {}): Harness {
    let settings: Settings = structuredClone({ ...DEFAULT_SETTINGS, ...settingsOverrides });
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
    return { host, nav, settings: () => settings };
}

/** Settings with a single non-separator widget line (no manual separators). */
function noSeparatorLines(): Partial<Settings> {
    return { lines: [[{ id: '1', type: 'model', color: 'cyan' }], [], []] };
}

function draw(view: { render(width: number): string[] }): string {
    return view.render(W).join('\n');
}

function hasSeparatorWidget(settings: Settings): boolean {
    return settings.lines.some((line) => line.some((item) => item.type === 'separator'));
}

describe('GlobalOverridesView rendering', () => {
    test('renders the title, subtitle, every option row, and the notes', () => {
        const out = draw(new GlobalOverridesView(makeHost().host));
        expect(out).toContain('Global Overrides');
        expect(out).toContain('Configure automatic padding and separators between widgets');
        expect(out).toContain('Global Bold:');
        expect(out).toContain('Minimalist Mode:');
        expect(out).toContain('Default Padding:');
        expect(out).toContain('Override FG Color:');
        expect(out).toContain('Override BG Color:');
        expect(out).toContain('Inherit Colors:');
        expect(out).toContain('Default Separator:');
        expect(out).toContain('Press ESC to go back');
        expect(out).toContain('These settings are applied during rendering');
        expect(out).toContain('Minimalist Mode: Strips decorative prefixes');
    });

    test('shows the hotkey hints for each interactive row', () => {
        const out = draw(new GlobalOverridesView(makeHost().host));
        expect(out).toContain('- Press (o) to toggle');
        expect(out).toContain('- Press (m) to toggle');
        expect(out).toContain('- Press (p) to edit');
        expect(out).toContain('- (f) cycle, (g) gradient, (x) clear');
        expect(out).toContain('- (b) cycle, (c) clear');
        expect(out).toContain('- Press (i) to toggle');
        expect(out).toContain('- Press (s) to edit');
    });

    test('reflects enabled/disabled toggle state', () => {
        const enabled = draw(new GlobalOverridesView(makeHost({ globalBold: true, inheritSeparatorColors: false }).host));
        expect(enabled).toContain('✓ Enabled');
        expect(enabled).toContain('✗ Disabled');
    });
});

describe('GlobalOverridesView toggles', () => {
    test('(o) toggles global bold', () => {
        const { host, settings } = makeHost({ globalBold: false });
        const view = new GlobalOverridesView(host);
        view.handleInput('o');
        expect(settings().globalBold).toBe(true);
        view.handleInput('O');
        expect(settings().globalBold).toBe(false);
    });

    test('(m) toggles minimalist mode', () => {
        const { host, settings } = makeHost({ minimalistMode: false });
        const view = new GlobalOverridesView(host);
        view.handleInput('m');
        expect(settings().minimalistMode).toBe(true);
    });

    test('(i) toggles inherit separator colors', () => {
        const { host, settings } = makeHost({ inheritSeparatorColors: false });
        const view = new GlobalOverridesView(host);
        view.handleInput('i');
        expect(settings().inheritSeparatorColors).toBe(true);
    });
});

describe('GlobalOverridesView override colors', () => {
    test('(f) cycles the foreground from none to the first palette color', () => {
        const { host, settings } = makeHost();
        const view = new GlobalOverridesView(host);
        expect(settings().overrideForegroundColor).toBeUndefined();
        view.handleInput('f');
        expect(settings().overrideForegroundColor).toBe('black');
    });

    test('(x) clears the foreground override', () => {
        const { host, settings } = makeHost({ overrideForegroundColor: 'red' });
        const view = new GlobalOverridesView(host);
        view.handleInput('x');
        expect(settings().overrideForegroundColor).toBeUndefined();
    });

    test('(b) cycles the background from none to the first palette color', () => {
        const { host, settings } = makeHost();
        const view = new GlobalOverridesView(host);
        expect(settings().overrideBackgroundColor).toBeUndefined();
        view.handleInput('b');
        expect(settings().overrideBackgroundColor).toBe('bgBlack');
    });

    test('(c) clears the background override', () => {
        const { host, settings } = makeHost({ overrideBackgroundColor: 'bgRed' });
        const view = new GlobalOverridesView(host);
        view.handleInput('c');
        expect(settings().overrideBackgroundColor).toBeUndefined();
    });

    test('shows the active override colors as swatches', () => {
        const out = draw(new GlobalOverridesView(makeHost({
            overrideForegroundColor: 'red',
            overrideBackgroundColor: 'bgBlue'
        }).host));
        expect(out).toContain('Red');
        expect(out).toContain('Blue');
    });
});

describe('GlobalOverridesView gradient sub-mode', () => {
    test('(g) enters the gradient picker for the foreground override', () => {
        const { host } = makeHost();
        const view = new GlobalOverridesView(host);
        view.handleInput('g');
        const out = draw(view);
        expect(out).toContain('Select Gradient - Override FG Color');
        expect(out).toContain('Custom (enter two hex stops)');
    });

    test('Enter applies the highlighted gradient preset', () => {
        const { host, settings } = makeHost();
        const view = new GlobalOverridesView(host);
        view.handleInput('g');
        view.handleInput(ENTER);
        expect(settings().overrideForegroundColor).toMatch(/^gradient:/);
    });

    test('selecting Custom opens the two-stop hex editor', () => {
        const { host } = makeHost();
        const view = new GlobalOverridesView(host);
        view.handleInput('g');
        view.handleInput(UP); // wrap to the "Custom" entry (last)
        view.handleInput(ENTER);
        expect(draw(view)).toContain('Enter START hex color');
    });

    test('ESC leaves the gradient picker without changing the override', () => {
        const { host, settings } = makeHost();
        const view = new GlobalOverridesView(host);
        view.handleInput('g');
        view.handleInput(ESC);
        expect(settings().overrideForegroundColor).toBeUndefined();
        expect(draw(view)).toContain('Global Overrides');
    });
});

describe('GlobalOverridesView default padding', () => {
    test('(p) edits and saves the padding value', () => {
        const { host, settings } = makeHost();
        const view = new GlobalOverridesView(host);
        view.handleInput('p');
        expect(draw(view)).toContain('Enter default padding');
        view.handleInput(' ');
        view.handleInput(ENTER);
        expect(settings().defaultPadding).toBe(' ');
    });

    test('ESC cancels the padding edit and keeps the previous value', () => {
        const { host, settings } = makeHost({ defaultPadding: '  ' });
        const view = new GlobalOverridesView(host);
        view.handleInput('p');
        view.handleInput('x');
        view.handleInput(ESC);
        expect(settings().defaultPadding).toBe('  ');
        expect(draw(view)).toContain('Default Padding:');
    });
});

describe('GlobalOverridesView default separator', () => {
    test('applies directly when there are no manual separators', () => {
        const { host, settings } = makeHost(noSeparatorLines());
        const view = new GlobalOverridesView(host);
        view.handleInput('s');
        view.handleInput('|');
        view.handleInput(ENTER);
        expect(settings().defaultSeparator).toBe('|');
    });

    test('clearing to empty removes the default separator', () => {
        const { host, settings } = makeHost({ ...noSeparatorLines(), defaultSeparator: ';' });
        const view = new GlobalOverridesView(host);
        view.handleInput('s');
        view.handleInput(BACKSPACE); // clear the ';'
        view.handleInput(ENTER);
        expect(settings().defaultSeparator).toBeUndefined();
    });

    test('prompts for confirmation before stripping manual separators, then applies', () => {
        const { host, settings } = makeHost(); // DEFAULT_SETTINGS line 0 has manual separators
        expect(hasSeparatorWidget(settings())).toBe(true);
        const view = new GlobalOverridesView(host);
        view.handleInput('s');
        view.handleInput('-');
        view.handleInput(ENTER); // triggers confirmation (non-empty + manual separators)
        expect(draw(view)).toContain('will remove all existing manual separators');
        view.handleInput(ENTER); // confirm highlights "Yes" first
        expect(settings().defaultSeparator).toBe('-');
        expect(hasSeparatorWidget(settings())).toBe(false);
    });

    test('cancelling the confirmation keeps the manual separators', () => {
        const { host, settings } = makeHost();
        const view = new GlobalOverridesView(host);
        view.handleInput('s');
        view.handleInput('-');
        view.handleInput(ENTER); // triggers confirmation
        view.handleInput(ESC); // cancel
        expect(settings().defaultSeparator).toBeUndefined();
        expect(hasSeparatorWidget(settings())).toBe(true);
        expect(draw(view)).toContain('Default Separator:');
    });
});

describe('GlobalOverridesView powerline gating', () => {
    const powerlineOn = (): Partial<Settings> => ({
        powerline: { ...DEFAULT_SETTINGS.powerline, enabled: true }
    });

    test('shows the powerline warning and disabled option labels', () => {
        const out = draw(new GlobalOverridesView(makeHost(powerlineOn()).host));
        expect(out).toContain('Some options are disabled while Powerline mode is active');
        expect(out).toContain('[disabled - Powerline active]');
    });

    test('(b), (c), (i) and (s) are inert while powerline is active', () => {
        const { host, settings } = makeHost(powerlineOn());
        const view = new GlobalOverridesView(host);
        view.handleInput('b');
        expect(settings().overrideBackgroundColor).toBeUndefined();
        view.handleInput('i');
        expect(settings().inheritSeparatorColors).toBe(false);
        view.handleInput('s');
        expect(draw(view)).not.toContain('Enter default separator');
    });

    test('foreground override still works while powerline is active', () => {
        const { host, settings } = makeHost(powerlineOn());
        const view = new GlobalOverridesView(host);
        view.handleInput('f');
        expect(settings().overrideForegroundColor).toBe('black');
    });
});

describe('GlobalOverridesView navigation', () => {
    test('ESC returns to the main menu', () => {
        const { host, nav } = makeHost();
        const view = new GlobalOverridesView(host);
        view.handleInput(ESC);
        expect(nav).toContain('main');
    });
});
