import { describe, expect, test } from 'bun:test';

import type { Theme } from '@earendil-works/pi-coding-agent';

import type { PowerlineConfig } from '../../types/PowerlineConfig';
import { DEFAULT_SETTINGS, type Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import type { ConfigHost, ViewId } from '../types';

import { PowerlineSetupView } from './PowerlineSetupView';
import { PowerlineSeparatorEditor } from './powerline/PowerlineSeparatorEditor';
import { PowerlineThemeSelector } from './powerline/PowerlineThemeSelector';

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
const W = 80;

interface Harness {
    host: ConfigHost;
    nav: ViewId[];
    settings: () => Settings;
}

function makeHost(
    powerlineOverrides: Partial<PowerlineConfig> = {},
    settingsOverrides: Partial<Settings> = {}
): Harness {
    let settings: Settings = structuredClone({
        ...DEFAULT_SETTINGS,
        ...settingsOverrides,
        powerline: { ...DEFAULT_SETTINGS.powerline, ...powerlineOverrides }
    });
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

function widget(id: string, type: string): WidgetItem {
    return { id, type };
}

function feed(view: { handleInput(data: string): void }, chars: string): void {
    for (const ch of chars) {
        view.handleInput(ch);
    }
}

function draw(view: { render(width: number): string[] }): string {
    return view.render(W).join('\n');
}

describe('PowerlineSeparatorEditor (separator mode)', () => {
    test('cycling right auto-inverts a left-facing glyph', () => {
        const { host, settings } = makeHost({ separators: ['\uE0B0'], separatorInvertBackground: [false] });
        const editor = new PowerlineSeparatorEditor(host, 'separator', () => {});

        editor.handleInput(RIGHT); // Triangle Right → Triangle Left (\uE0B2, left-facing)

        expect(settings().powerline.separators[0]).toBe('\uE0B2');
        expect(settings().powerline.separatorInvertBackground[0]).toBe(true);
        const out = draw(editor);
        expect(out).toContain('Triangle Left');
        expect(out).toContain('[Inverted]');
    });

    test('(t) toggles inversion on the selected separator', () => {
        const { host, settings } = makeHost({ separators: ['\uE0B0'], separatorInvertBackground: [false] });
        const editor = new PowerlineSeparatorEditor(host, 'separator', () => {});

        editor.handleInput('t');
        expect(settings().powerline.separatorInvertBackground[0]).toBe(true);
        editor.handleInput('t');
        expect(settings().powerline.separatorInvertBackground[0]).toBe(false);
    });

    test('(h)ex entry replaces the glyph with the decoded code point', () => {
        const { host, settings } = makeHost({ separators: ['\uE0B0'], separatorInvertBackground: [false] });
        const editor = new PowerlineSeparatorEditor(host, 'separator', () => {});

        editor.handleInput('h');
        feed(editor, 'E0B4'); // Round Right
        editor.handleInput(ENTER);

        expect(settings().powerline.separators[0]).toBe('\uE0B4');
        expect(draw(editor)).toContain('Round Right');
    });

    test('(a)dd grows the list; separators keep a minimum of one on (d)elete', () => {
        const { host, settings } = makeHost({ separators: ['\uE0B0'], separatorInvertBackground: [false] });
        const editor = new PowerlineSeparatorEditor(host, 'separator', () => {});

        editor.handleInput('d'); // only one → cannot delete
        expect(settings().powerline.separators.length).toBe(1);

        editor.handleInput('a');
        expect(settings().powerline.separators.length).toBe(2);

        editor.handleInput('d');
        expect(settings().powerline.separators.length).toBe(1);
    });

    test('ESC calls back', () => {
        const { host } = makeHost();
        let back = false;
        const editor = new PowerlineSeparatorEditor(host, 'separator', () => { back = true; });
        editor.handleInput(ESC);
        expect(back).toBe(true);
    });
});

describe('PowerlineSeparatorEditor (cap mode)', () => {
    test('empty caps render a hint and (a)dd/(d)elete have no minimum', () => {
        const { host, settings } = makeHost({ startCaps: [] });
        const editor = new PowerlineSeparatorEditor(host, 'startCap', () => {});

        expect(draw(editor)).toContain("(none configured - press 'a' to add)");

        editor.handleInput('a');
        expect(settings().powerline.startCaps.length).toBe(1);

        editor.handleInput('d'); // caps have no minimum
        expect(settings().powerline.startCaps.length).toBe(0);
    });

    test('help text omits (t)oggle invert outside separator mode', () => {
        const { host } = makeHost({ startCaps: ['\uE0B2'] });
        const editor = new PowerlineSeparatorEditor(host, 'startCap', () => {});
        const out = draw(editor);
        expect(out).toContain('Powerline Start Cap Configuration');
        expect(out).not.toContain('(t)oggle invert');
    });
});

describe('PowerlineThemeSelector', () => {
    function open(onBack: () => void = () => {}) {
        const { host, settings } = makeHost(
            { enabled: true, theme: 'nord-aurora' },
            { colorLevel: 2, lines: [[widget('1', 'model')]] }
        );
        return { host, settings, selector: new PowerlineThemeSelector(host, onBack) };
    }

    test('renders the list with the original tag and customize hint', () => {
        const { selector } = open();
        const out = draw(selector);
        expect(out).toContain('Powerline Theme Selection');
        expect(out).toContain('Nord Aurora');
        expect(out).toContain('(original)');
        expect(out).toContain('(c)ustomize theme');
    });

    test('navigating live-previews the highlighted theme', () => {
        const { settings, selector } = open();
        selector.handleInput(DOWN); // nord-aurora → monokai
        expect(settings().powerline.theme).toBe('monokai');
    });

    test('ESC restores the settings captured on entry and calls back', () => {
        let back = false;
        const { settings, selector } = open(() => { back = true; });
        selector.handleInput(DOWN); // preview monokai
        selector.handleInput(ESC);
        expect(settings().powerline.theme).toBe('nord-aurora');
        expect(back).toBe(true);
    });

    test('Enter keeps the previewed theme and calls back', () => {
        let back = false;
        const { settings, selector } = open(() => { back = true; });
        selector.handleInput(DOWN); // preview monokai
        selector.handleInput(ENTER);
        expect(back).toBe(true);
        expect(settings().powerline.theme).toBe('monokai');
    });

    test('(c) confirms then copies the palette onto widgets in custom mode', () => {
        const { settings, selector } = open();
        selector.handleInput('c');
        expect(draw(selector)).toContain('Confirm Customization');

        selector.handleInput(ENTER); // Yes is the initial highlight
        const s = settings();
        expect(s.powerline.theme).toBe('custom');
        expect(s.lines[0]?.[0]?.color).toBe('ansi256:231'); // nord-aurora level-2 fg[0]
    });
});

describe('PowerlineSetupView', () => {
    test('disabled state shows status lines and the enable hint', () => {
        const { host } = makeHost();
        const out = draw(new PowerlineSetupView(host));
        expect(out).toContain('Powerline Setup');
        expect(out).toContain('Font Status:');
        expect(out).toContain('Powerline Mode:');
        expect(out).toContain('Disabled');
        expect(out).toContain('Enable Powerline mode to configure');
    });

    test('(t) with no manual separators enables directly with a space padding', () => {
        const { host, settings } = makeHost({}, { lines: [[widget('m', 'model')]] });
        const view = new PowerlineSetupView(host);
        view.handleInput('t');
        expect(settings().powerline.enabled).toBe(true);
        expect(settings().defaultPadding).toBe(' ');
    });

    test('(t) with manual separators confirms, then strips them on Yes', () => {
        const { host, settings } = makeHost({}, { lines: [[widget('m', 'model'), widget('s', 'separator')]] });
        const view = new PowerlineSetupView(host);
        view.handleInput('t');
        expect(draw(view)).toContain('Warning: Enabling Powerline');

        view.handleInput(ENTER); // confirm Yes
        expect(settings().powerline.enabled).toBe(true);
        expect(settings().lines[0]?.some((w) => w.type === 'separator')).toBe(false);
    });

    test('when enabled, (a) and (c) toggle align / continue', () => {
        const { host, settings } = makeHost({ enabled: true });
        const view = new PowerlineSetupView(host);
        view.handleInput('a');
        expect(settings().powerline.autoAlign).toBe(true);
        view.handleInput('c');
        expect(settings().powerline.continueThemeAcrossLines).toBe(true);
    });

    test('(i) opens a read-only manual-install guide, dismissed by any key', () => {
        const { host } = makeHost();
        const view = new PowerlineSetupView(host);
        view.handleInput('i');
        const guide = draw(view);
        expect(guide.toLowerCase()).toContain('manually');
        expect(guide).toContain('https://github.com/powerline/fonts');

        view.handleInput('x'); // any key returns
        expect(draw(view)).toContain('Font Status:');
    });

    test('selecting a menu item opens its sub-editor; ESC returns to the menu', () => {
        const { host } = makeHost({ enabled: true });
        const view = new PowerlineSetupView(host);
        draw(view); // sync the menu to its enabled items
        view.handleInput(ENTER); // cursor on "Separator"
        expect(draw(view)).toContain('Powerline Separator Configuration');

        view.handleInput(ESC); // editor back → menu
        expect(draw(view)).toContain('Powerline Setup');
    });

    test('ESC on the menu returns to the main screen', () => {
        const { host, nav } = makeHost({ enabled: true });
        const view = new PowerlineSetupView(host);
        draw(view);
        view.handleInput(ESC);
        expect(nav).toContain('main');
    });
});
