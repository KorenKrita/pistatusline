import { describe, expect, test } from 'bun:test';

import type { PowerlineConfig } from '../../../types/PowerlineConfig';

import {
    addGlyph,
    canDeleteGlyph,
    clearGlyphs,
    cyclePreset,
    deleteGlyph,
    describeGlyph,
    getCapSummary,
    getSeparatorSummary,
    getThemeSummary,
    glyphFromHex,
    insertGlyph,
    isValidGlyphHex,
    readGlyphs,
    toggleInvert,
    writeGlyphs
} from './glyphs';

const TRI_RIGHT = '\uE0B0';
const TRI_LEFT = '\uE0B2';
const ROUND_RIGHT = '\uE0B4';
const ROUND_LEFT = '\uE0B6';

function powerline(overrides: Partial<PowerlineConfig> = {}): PowerlineConfig {
    return {
        enabled: false,
        separators: [TRI_RIGHT],
        separatorInvertBackground: [false],
        startCaps: [],
        endCaps: [],
        theme: undefined,
        autoAlign: false,
        continueThemeAcrossLines: false,
        ...overrides
    };
}

describe('cyclePreset', () => {
    test('cycles right through separator presets and auto-inverts left-facing glyphs', () => {
        const result = cyclePreset([TRI_RIGHT], [false], 0, 'separator', 'right');
        expect(result.separators).toEqual([TRI_LEFT]);
        expect(result.invertBgs).toEqual([true]); // Triangle Left is left-facing
    });

    test('cycles left with wraparound', () => {
        const result = cyclePreset([TRI_RIGHT], [false], 0, 'separator', 'left');
        expect(result.separators).toEqual([ROUND_LEFT]); // wraps to last preset
        expect(result.invertBgs).toEqual([true]);
    });

    test('a custom glyph jumps to the first preset going right', () => {
        const result = cyclePreset(['x'], [false], 0, 'separator', 'right');
        expect(result.separators).toEqual([TRI_RIGHT]);
        expect(result.invertBgs).toEqual([false]);
    });

    test('no-op on an empty list', () => {
        const result = cyclePreset([], [], 0, 'endCap', 'right');
        expect(result.separators).toEqual([]);
    });

    test('cap mode does not track inversion', () => {
        const result = cyclePreset([TRI_RIGHT], [], 0, 'startCap', 'right');
        expect(result.invertBgs).toEqual([]);
    });
});

describe('addGlyph / insertGlyph', () => {
    test('add on an empty list seeds the default and selects it', () => {
        const result = addGlyph([], [], 0, 'separator');
        expect(result.separators).toEqual([TRI_RIGHT]);
        expect(result.invertBgs).toEqual([false]);
        expect(result.selectedIndex).toBe(0);
    });

    test('add inserts after the selection and moves the cursor forward', () => {
        const result = addGlyph([TRI_RIGHT, ROUND_RIGHT], [false, false], 0, 'separator');
        expect(result.separators).toEqual([TRI_RIGHT, TRI_RIGHT, ROUND_RIGHT]);
        expect(result.selectedIndex).toBe(1);
    });

    test('insert inserts before the selection and keeps the cursor on the new glyph', () => {
        const result = insertGlyph([TRI_RIGHT, ROUND_RIGHT], [false, false], 1, 'separator');
        expect(result.separators).toEqual([TRI_RIGHT, TRI_RIGHT, ROUND_RIGHT]);
        expect(result.selectedIndex).toBe(1);
    });
});

describe('deleteGlyph / canDeleteGlyph', () => {
    test('separators keep at least one; caps have no minimum', () => {
        expect(canDeleteGlyph([TRI_RIGHT], 'separator')).toBe(false);
        expect(canDeleteGlyph([TRI_RIGHT, ROUND_RIGHT], 'separator')).toBe(true);
        expect(canDeleteGlyph([TRI_RIGHT], 'startCap')).toBe(true);
        expect(canDeleteGlyph([], 'endCap')).toBe(true);
    });

    test('deletes the selection and clamps the cursor', () => {
        const result = deleteGlyph([TRI_RIGHT, ROUND_RIGHT, TRI_LEFT], [false, false, true], 2, 'separator');
        expect(result.separators).toEqual([TRI_RIGHT, ROUND_RIGHT]);
        expect(result.invertBgs).toEqual([false, false]);
        expect(result.selectedIndex).toBe(1);
    });
});

describe('clearGlyphs', () => {
    test('separators reset to a single right-facing triangle', () => {
        expect(clearGlyphs('separator')).toEqual({ separators: [TRI_RIGHT], invertBgs: [false], selectedIndex: 0 });
    });

    test('caps clear to empty', () => {
        expect(clearGlyphs('startCap')).toEqual({ separators: [], invertBgs: [], selectedIndex: 0 });
    });
});

describe('hex glyphs', () => {
    test('validates 4-6 digit code points', () => {
        expect(isValidGlyphHex('E0B0')).toBe(true);
        expect(isValidGlyphHex('1F984')).toBe(true);
        expect(isValidGlyphHex('ABC')).toBe(false); // too short
        expect(isValidGlyphHex('1234567')).toBe(false); // too long
        expect(isValidGlyphHex('110000')).toBe(false); // above 0x10FFFF
    });

    test('replaces the selected glyph with the decoded character', () => {
        const result = glyphFromHex([TRI_RIGHT], [false], 0, '2764');
        expect(result?.separators).toEqual(['\u2764']);
    });

    test('adds to an empty list', () => {
        const result = glyphFromHex([], [], 0, 'E0B0');
        expect(result?.separators).toEqual([TRI_RIGHT]);
    });

    test('rejects invalid hex', () => {
        expect(glyphFromHex([TRI_RIGHT], [false], 0, 'zz')).toBeNull();
    });
});

describe('toggleInvert', () => {
    test('flips the selected inversion flag', () => {
        expect(toggleInvert([false, false], 1)).toEqual([false, true]);
        expect(toggleInvert([false, true], 1)).toEqual([false, false]);
    });
});

describe('read / write glyphs', () => {
    test('round-trips separator glyphs with inversion', () => {
        const config = powerline({ separators: [TRI_RIGHT, TRI_LEFT], separatorInvertBackground: [false, true] });
        expect(readGlyphs(config, 'separator')).toEqual({ separators: [TRI_RIGHT, TRI_LEFT], invertBgs: [false, true] });

        const written = writeGlyphs(config, 'separator', [ROUND_RIGHT], [false]);
        expect(written.separators).toEqual([ROUND_RIGHT]);
        expect(written.separatorInvertBackground).toEqual([false]);
    });

    test('writes caps into the correct arrays', () => {
        const config = powerline();
        expect(writeGlyphs(config, 'startCap', [TRI_LEFT], []).startCaps).toEqual([TRI_LEFT]);
        expect(writeGlyphs(config, 'endCap', [TRI_RIGHT], []).endCaps).toEqual([TRI_RIGHT]);
    });

    test('writeGlyphs pads the inversion array to match separators', () => {
        const config = powerline();
        const written = writeGlyphs(config, 'separator', [TRI_RIGHT, ROUND_RIGHT], [true]);
        expect(written.separatorInvertBackground).toEqual([true, false]);
    });
});

describe('menu summaries', () => {
    test('separator summary names presets, flags multiples, and marks custom', () => {
        expect(getSeparatorSummary(powerline({ separators: [TRI_RIGHT] }))).toBe(`${TRI_RIGHT} - Triangle Right`);
        expect(getSeparatorSummary(powerline({ separators: [TRI_RIGHT, TRI_LEFT] }))).toBe('multiple');
        expect(getSeparatorSummary(powerline({ separators: ['x'] }))).toBe('x - Custom');
    });

    test('cap summary handles none / multiple / preset', () => {
        expect(getCapSummary(powerline({ startCaps: [] }), 'start')).toBe('none');
        expect(getCapSummary(powerline({ startCaps: [TRI_LEFT, ROUND_LEFT] }), 'start')).toBe('multiple');
        expect(getCapSummary(powerline({ endCaps: [TRI_RIGHT] }), 'end')).toBe(`${TRI_RIGHT} - Triangle`);
    });

    test('theme summary capitalises or reports custom', () => {
        expect(getThemeSummary(powerline({ theme: undefined }))).toBe('Custom');
        expect(getThemeSummary(powerline({ theme: 'custom' }))).toBe('Custom');
        expect(getThemeSummary(powerline({ theme: 'nord' }))).toBe('Nord');
    });
});

describe('describeGlyph', () => {
    test('names presets and shows inversion in separator mode', () => {
        expect(describeGlyph(TRI_RIGHT, 0, 'separator', [false])).toBe(`${TRI_RIGHT} - Triangle Right`);
        expect(describeGlyph(TRI_LEFT, 0, 'separator', [true])).toBe(`${TRI_LEFT} - Triangle Left [Inverted]`);
    });

    test('describes custom glyphs with their code point', () => {
        expect(describeGlyph('A', 0, 'endCap', [])).toBe('A - Custom (U+0041)');
    });
});
