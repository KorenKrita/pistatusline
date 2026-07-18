import { describe, expect, test } from 'bun:test';

import type { RenderContext } from '../types/RenderContext';
import { DEFAULT_SETTINGS, type Settings } from '../types/Settings';
import type { WidgetItem } from '../types/Widget';
import { getVisibleText } from '../utils/ansi';

import { collectSpeedWindowsSeconds, renderStatusLines } from './render-statusline';

const context: RenderContext = { terminalWidth: 200, isPreview: false };

let nextId = 0;
function text(customText: string): WidgetItem {
    return { id: `w${nextId++}`, type: 'custom-text', customText };
}
function speed(type: string, windowSeconds?: number): WidgetItem {
    const base: WidgetItem = { id: `s${nextId++}`, type };
    return windowSeconds === undefined
        ? base
        : { ...base, metadata: { windowSeconds: String(windowSeconds) } };
}
function withLines(lines: WidgetItem[][]): Settings {
    return { ...DEFAULT_SETTINGS, lines };
}

describe('renderStatusLines', () => {
    test('emits one string per populated line and skips empty lines', () => {
        const out = renderStatusLines(withLines([[text('AAA')], [], []]), context);
        expect(out).toHaveLength(1);
        expect(getVisibleText(out[0]!)).toContain('AAA');
    });

    test('renders multiple populated lines in order', () => {
        const out = renderStatusLines(withLines([[text('LINE1')], [text('LINE2')]]), context);
        expect(out).toHaveLength(2);
        expect(getVisibleText(out[0]!)).toContain('LINE1');
        expect(getVisibleText(out[1]!)).toContain('LINE2');
    });

    test('skips lines whose widgets all render empty', () => {
        const out = renderStatusLines(withLines([[text('')], [text('KEEP')]]), context);
        expect(out).toHaveLength(1);
        expect(getVisibleText(out[0]!)).toContain('KEEP');
    });

    test('renders the DEFAULT_SETTINGS layout without throwing or emitting blank lines', () => {
        const out = renderStatusLines(DEFAULT_SETTINGS, context);
        expect(Array.isArray(out)).toBe(true);
        for (const line of out) {
            expect(getVisibleText(line).trim().length).toBeGreaterThan(0);
        }
    });
});

describe('collectSpeedWindowsSeconds', () => {
    test('collects distinct positive windows from speed widgets', () => {
        const windows = collectSpeedWindowsSeconds([
            [speed('input-speed', 30), speed('output-speed', 60)],
            [speed('total-speed', 30)]
        ]);
        expect(windows.sort((a, b) => a - b)).toEqual([30, 60]);
    });

    test('ignores session-average speed widgets (window 0 or unset)', () => {
        const windows = collectSpeedWindowsSeconds([[speed('input-speed', 0), speed('total-speed')]]);
        expect(windows).toEqual([]);
    });

    test('ignores non-speed widgets even with a windowSeconds metadata', () => {
        const widget: WidgetItem = {
            id: 'x',
            type: 'custom-text',
            customText: 'x',
            metadata: { windowSeconds: '45' }
        };
        expect(collectSpeedWindowsSeconds([[widget]])).toEqual([]);
    });

    test('returns empty for an empty layout', () => {
        expect(collectSpeedWindowsSeconds([[], []])).toEqual([]);
    });
});
