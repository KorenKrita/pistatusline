import { describe, expect, test } from 'bun:test';

import type { Theme } from '@earendil-works/pi-coding-agent';

import type { FlexMode } from '../../types/FlexMode';
import { DEFAULT_SETTINGS, type Settings } from '../../types/Settings';
import type { ConfigHost, ViewId } from '../types';

import {
    buildTerminalWidthItems,
    getTerminalWidthSelectionIndex,
    TerminalWidthView,
    validateCompactThresholdInput
} from './TerminalWidthView';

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

function feed(view: { handleInput(data: string): void }, chars: string): void {
    for (const ch of chars) {
        view.handleInput(ch);
    }
}

function draw(view: { render(width: number): string[] }): string {
    return view.render(W).join('\n');
}

describe('getTerminalWidthSelectionIndex', () => {
    test('maps each flex mode to its index, unknown to 0', () => {
        expect(getTerminalWidthSelectionIndex('full')).toBe(0);
        expect(getTerminalWidthSelectionIndex('full-minus-40')).toBe(1);
        expect(getTerminalWidthSelectionIndex('full-until-compact')).toBe(2);
    });
});

describe('validateCompactThresholdInput', () => {
    test('accepts values in 1-99', () => {
        expect(validateCompactThresholdInput('1')).toBeNull();
        expect(validateCompactThresholdInput('60')).toBeNull();
        expect(validateCompactThresholdInput('99')).toBeNull();
    });

    test('rejects non-numbers', () => {
        expect(validateCompactThresholdInput('')).toBe('Please enter a valid number');
        expect(validateCompactThresholdInput('abc')).toBe('Please enter a valid number');
    });

    test('rejects out-of-range values with the entered value echoed', () => {
        expect(validateCompactThresholdInput('0')).toBe('Value must be between 1 and 99 (you entered 0)');
        expect(validateCompactThresholdInput('100')).toBe('Value must be between 1 and 99 (you entered 100)');
    });
});

describe('buildTerminalWidthItems', () => {
    const sublabelsOf = (mode: FlexMode, threshold: number): (string | null | undefined)[] =>
        buildTerminalWidthItems(mode, threshold).map((item) => (item === '-' ? null : item.sublabel));

    test('marks the active mode and shows the threshold', () => {
        const subs = sublabelsOf('full-until-compact', 75);
        expect(subs[0]).toBeUndefined(); // full: not active, no default marker
        expect(subs[1]).toBe('(default)'); // full-minus-40: inactive default
        expect(subs[2]).toBe('(threshold 75%, active)');
    });

    test('marks full-minus-40 active when selected', () => {
        expect(sublabelsOf('full-minus-40', 60)[1]).toBe('(active)');
    });
});

describe('TerminalWidthView', () => {
    test('renders the title, both notes, and all three modes', () => {
        const { host } = makeHost();
        const out = draw(new TerminalWidthView(host));
        expect(out).toContain('Terminal Width');
        expect(out).toContain('where long lines are truncated');
        expect(out).toContain('detected heuristically');
        expect(out).toContain('Full width always');
        expect(out).toContain('Full width minus 40');
        expect(out).toContain('Full width until compact');
    });

    test('highlights the active flex mode on entry', () => {
        const { host } = makeHost({ flexMode: 'full-until-compact' });
        const out = draw(new TerminalWidthView(host));
        const highlighted = out.split('\n').find((line) => line.includes('▶'));
        expect(highlighted).toContain('Full width until compact');
    });

    test('selecting a mode commits it immediately', () => {
        const { host, settings } = makeHost({ flexMode: 'full-minus-40' });
        const view = new TerminalWidthView(host);
        view.handleInput(UP); // full-minus-40 (idx 1) → full (idx 0)
        view.handleInput(ENTER);
        expect(settings().flexMode).toBe('full');
    });

    test('choosing full-until-compact opens the inline threshold editor', () => {
        const { host, settings } = makeHost({ flexMode: 'full-minus-40' });
        const view = new TerminalWidthView(host);
        view.handleInput(DOWN); // → full-until-compact (idx 2)
        view.handleInput(ENTER);
        expect(settings().flexMode).toBe('full-until-compact');
        expect(draw(view)).toContain('Enter compact threshold (1-99):');
    });

    test('entering a valid threshold commits it and closes the editor', () => {
        const { host, settings } = makeHost({ flexMode: 'full-minus-40', compactThreshold: 60 });
        const view = new TerminalWidthView(host);
        view.handleInput(DOWN);
        view.handleInput(ENTER); // open editor (input seeded with '60')
        feed(view, BACKSPACE + BACKSPACE); // clear
        feed(view, '75');
        view.handleInput(ENTER);
        expect(settings().compactThreshold).toBe(75);
        const out = draw(view);
        expect(out).not.toContain('Enter compact threshold');
        expect(out).toContain('threshold 75%');
    });

    test('an invalid threshold shows an error and keeps the editor open', () => {
        const { host, settings } = makeHost({ flexMode: 'full-minus-40', compactThreshold: 60 });
        const view = new TerminalWidthView(host);
        view.handleInput(DOWN);
        view.handleInput(ENTER);
        feed(view, BACKSPACE + BACKSPACE); // clear to empty
        view.handleInput(ENTER); // empty → invalid
        expect(draw(view)).toContain('Please enter a valid number');
        feed(view, '0'); // 0 is out of range
        view.handleInput(ENTER);
        expect(draw(view)).toContain('Value must be between 1 and 99 (you entered 0)');
        expect(settings().compactThreshold).toBe(60); // unchanged
    });

    test('ESC in the editor cancels without changing the threshold', () => {
        const { host, settings } = makeHost({ flexMode: 'full-minus-40', compactThreshold: 60 });
        const view = new TerminalWidthView(host);
        view.handleInput(DOWN);
        view.handleInput(ENTER);
        feed(view, BACKSPACE + BACKSPACE);
        feed(view, '5');
        view.handleInput(ESC);
        expect(settings().compactThreshold).toBe(60);
        expect(draw(view)).toContain('Full width until compact'); // back on the list
    });

    test('threshold input is capped at two digits', () => {
        const { host } = makeHost({ flexMode: 'full-minus-40', compactThreshold: 60 });
        const view = new TerminalWidthView(host);
        view.handleInput(DOWN);
        view.handleInput(ENTER);
        feed(view, BACKSPACE + BACKSPACE);
        feed(view, '123'); // third digit rejected
        expect(draw(view)).toContain('Enter compact threshold (1-99): 12%');
    });

    test('ESC on the list returns to Terminal Options', () => {
        const { host, nav } = makeHost();
        const view = new TerminalWidthView(host);
        view.handleInput(ESC);
        expect(nav).toContain('terminalConfig');
    });

    test('the Back entry returns to Terminal Options', () => {
        const { host, nav } = makeHost({ flexMode: 'full' });
        const view = new TerminalWidthView(host);
        // full (idx 0) → down past the three modes to "← Back", then Enter.
        view.handleInput(DOWN);
        view.handleInput(DOWN);
        view.handleInput(DOWN);
        view.handleInput(ENTER);
        expect(nav).toContain('terminalConfig');
    });
});
