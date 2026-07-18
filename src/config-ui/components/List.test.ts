import { describe, expect, test } from 'bun:test';

import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth } from '@earendil-works/pi-tui';

import { List, type ListItemInput } from './List';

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

function menu(): ListItemInput[] {
    return [
        { label: 'Alpha', value: 'alpha', description: 'first option' },
        { label: 'Beta', value: 'beta' },
        '-',
        { label: 'Gamma', value: 'gamma', disabled: true },
        { label: 'Delta', value: 'delta' }
    ];
}

describe('List rendering', () => {
    test('marks the selected row and shows its description', () => {
        const list = new List(theme, menu());
        const lines = list.render(40);

        expect(lines[0]).toBe('▶  Alpha');
        expect(lines[1]).toBe('   Beta');
        expect(lines[2]).toBe(''); // separator
        expect(lines[3]).toBe('   Gamma'); // disabled, still shown
        expect(lines[4]).toBe('   Delta');
        // description panel for the selected (Alpha) entry
        expect(lines).toContain('  first option');
    });

    test('truncates long labels to the width', () => {
        const list = new List(theme, [{ label: 'x'.repeat(100), value: 'x' }]);
        const [line] = list.render(10);
        expect(visibleWidth(line ?? '')).toBeLessThanOrEqual(10);
    });
});

describe('List navigation', () => {
    test('down moves to the next selectable entry, skipping disabled + separators', () => {
        const list = new List(theme, menu());
        list.handleInput(DOWN); // Alpha -> Beta
        expect(list.render(40)[1]).toBe('▶  Beta');

        list.handleInput(DOWN); // Beta -> Delta (Gamma disabled, '-' skipped)
        const lines = list.render(40);
        expect(lines[4]).toBe('▶  Delta');
        expect(lines[1]).toBe('   Beta');
    });

    test('wraps from the last entry back to the first', () => {
        const list = new List(theme, menu());
        list.handleInput(DOWN);
        list.handleInput(DOWN); // now on Delta (last selectable)
        list.handleInput(DOWN); // wraps to Alpha
        expect(list.render(40)[0]).toBe('▶  Alpha');
    });

    test('up from the first entry wraps to the last', () => {
        const list = new List(theme, menu());
        list.handleInput(UP);
        expect(list.render(40)[4]).toBe('▶  Delta');
    });

    test('wrapNavigation:false clamps at the ends', () => {
        const list = new List(theme, menu(), { wrapNavigation: false });
        list.handleInput(UP); // already at top, stays
        expect(list.render(40)[0]).toBe('▶  Alpha');
    });

    test('enter fires onSelect with the current value and index', () => {
        const list = new List(theme, menu());
        const calls: Array<{ value: string; index: number }> = [];
        list.onSelect = (value, index) => calls.push({ value, index });
        list.handleInput(DOWN); // -> Beta (index 1 among selectables)
        list.handleInput(ENTER);
        expect(calls).toEqual([{ value: 'beta', index: 1 }]);
    });

    test('onSelectionChange reports each cursor move', () => {
        const list = new List(theme, menu());
        const seen: string[] = [];
        list.onSelectionChange = (value) => seen.push(value);
        list.handleInput(DOWN);
        list.handleInput(DOWN);
        expect(seen).toEqual(['beta', 'delta']);
    });
});

describe('List back button', () => {
    test('appends a Back entry that selects with value "back"', () => {
        const list = new List(theme, [{ label: 'Alpha', value: 'alpha' }], { showBackButton: true });
        const selectedValues: string[] = [];
        list.onSelect = (value) => selectedValues.push(value);
        const lines = list.render(40);
        expect(lines.some((line) => line.includes('← Back'))).toBe(true);

        list.handleInput(DOWN); // Alpha -> Back
        list.handleInput(ENTER);
        expect(selectedValues).toEqual(['back']);
    });
});
