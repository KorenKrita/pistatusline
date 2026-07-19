import type { PowerlineConfig } from '../../../types/PowerlineConfig';

/** A named Powerline glyph offered as a quick-pick preset. */
export interface GlyphPreset {
    char: string;
    name: string;
    hex: string;
}

/** Which glyph array of the Powerline config an editor instance is editing. */
export type GlyphMode = 'separator' | 'startCap' | 'endCap';

export const SEPARATOR_PRESETS: GlyphPreset[] = [
    { char: '\uE0B0', name: 'Triangle Right', hex: 'E0B0' },
    { char: '\uE0B2', name: 'Triangle Left', hex: 'E0B2' },
    { char: '\uE0B4', name: 'Round Right', hex: 'E0B4' },
    { char: '\uE0B6', name: 'Round Left', hex: 'E0B6' }
];

export const START_CAP_PRESETS: GlyphPreset[] = [
    { char: '\uE0B2', name: 'Triangle', hex: 'E0B2' },
    { char: '\uE0B6', name: 'Round', hex: 'E0B6' },
    { char: '\uE0BA', name: 'Lower Triangle', hex: 'E0BA' },
    { char: '\uE0BE', name: 'Diagonal', hex: 'E0BE' }
];

export const END_CAP_PRESETS: GlyphPreset[] = [
    { char: '\uE0B0', name: 'Triangle', hex: 'E0B0' },
    { char: '\uE0B4', name: 'Round', hex: 'E0B4' },
    { char: '\uE0B8', name: 'Lower Triangle', hex: 'E0B8' },
    { char: '\uE0BC', name: 'Diagonal', hex: 'E0BC' }
];

/** Left-facing separators want the segment background inverted so the point reads correctly. */
const LEFT_FACING = new Set(['\uE0B2', '\uE0B6']);

export function presetsForMode(mode: GlyphMode): GlyphPreset[] {
    switch (mode) {
        case 'separator':
            return SEPARATOR_PRESETS;
        case 'startCap':
            return START_CAP_PRESETS;
        case 'endCap':
            return END_CAP_PRESETS;
    }
}

/** The current glyph array + inversion flags for the given mode. */
export function readGlyphs(
    powerline: PowerlineConfig,
    mode: GlyphMode
): { separators: string[]; invertBgs: boolean[] } {
    switch (mode) {
        case 'separator':
            return { separators: powerline.separators, invertBgs: powerline.separatorInvertBackground };
        case 'startCap':
            return { separators: powerline.startCaps, invertBgs: [] };
        case 'endCap':
            return { separators: powerline.endCaps, invertBgs: [] };
    }
}

/** Write a new glyph array (and, for separators, its inversion flags) back into the config. */
export function writeGlyphs(
    powerline: PowerlineConfig,
    mode: GlyphMode,
    separators: string[],
    invertBgs: boolean[]
): PowerlineConfig {
    switch (mode) {
        case 'separator':
            return {
                ...powerline,
                separators,
                separatorInvertBackground: separators.map((_, index) => invertBgs[index] ?? false)
            };
        case 'startCap':
            return { ...powerline, startCaps: separators };
        case 'endCap':
            return { ...powerline, endCaps: separators };
    }
}

/** Result of a glyph-list mutation: the new arrays plus where the cursor should land. */
export interface GlyphEdit {
    separators: string[];
    invertBgs: boolean[];
    selectedIndex: number;
}

function defaultGlyph(mode: GlyphMode): { char: string; invert: boolean } {
    const char = presetsForMode(mode)[0]?.char ?? '\uE0B0';
    return { char, invert: LEFT_FACING.has(char) };
}

/**
 * Cycle the selected glyph to the next/previous preset. A custom (non-preset)
 * glyph jumps to the first preset going right, or the last going left. In
 * separator mode the inversion flag auto-tracks left-facing glyphs.
 */
export function cyclePreset(
    separators: string[],
    invertBgs: boolean[],
    selectedIndex: number,
    mode: GlyphMode,
    direction: 'left' | 'right'
): GlyphEdit {
    if (separators.length === 0) {
        return { separators, invertBgs, selectedIndex };
    }

    const presets = presetsForMode(mode);
    const currentChar = separators[selectedIndex] ?? '\uE0B0';
    const currentPresetIndex = presets.findIndex((preset) => preset.char === currentChar);

    let newIndex: number;
    if (currentPresetIndex !== -1) {
        newIndex = direction === 'right'
            ? (currentPresetIndex + 1) % presets.length
            : (currentPresetIndex === 0 ? presets.length - 1 : currentPresetIndex - 1);
    } else {
        newIndex = direction === 'right' ? 0 : presets.length - 1;
    }

    const newChar = presets[newIndex]?.char ?? presets[0]?.char ?? '\uE0B0';
    const newSeparators = [...separators];
    newSeparators[selectedIndex] = newChar;

    const newInvertBgs = mode === 'separator' ? [...invertBgs] : [];
    if (mode === 'separator') {
        newInvertBgs[selectedIndex] = LEFT_FACING.has(newChar);
    }

    return { separators: newSeparators, invertBgs: newInvertBgs, selectedIndex };
}

/** Add a default glyph after the selection (or as the first item when empty). */
export function addGlyph(
    separators: string[],
    invertBgs: boolean[],
    selectedIndex: number,
    mode: GlyphMode
): GlyphEdit {
    const { char, invert } = defaultGlyph(mode);
    const newSeparators = [...separators];
    const newInvertBgs = mode === 'separator' ? [...invertBgs] : [];

    if (separators.length === 0) {
        newSeparators.push(char);
        if (mode === 'separator') {
            newInvertBgs.push(invert);
        }
        return { separators: newSeparators, invertBgs: newInvertBgs, selectedIndex: 0 };
    }

    newSeparators.splice(selectedIndex + 1, 0, char);
    if (mode === 'separator') {
        newInvertBgs.splice(selectedIndex + 1, 0, invert);
    }

    return { separators: newSeparators, invertBgs: newInvertBgs, selectedIndex: selectedIndex + 1 };
}

/** Insert a default glyph before the selection (or as the first item when empty). */
export function insertGlyph(
    separators: string[],
    invertBgs: boolean[],
    selectedIndex: number,
    mode: GlyphMode
): GlyphEdit {
    const { char, invert } = defaultGlyph(mode);
    const newSeparators = [...separators];
    const newInvertBgs = mode === 'separator' ? [...invertBgs] : [];

    if (separators.length === 0) {
        newSeparators.push(char);
        if (mode === 'separator') {
            newInvertBgs.push(invert);
        }
        return { separators: newSeparators, invertBgs: newInvertBgs, selectedIndex: 0 };
    }

    newSeparators.splice(selectedIndex, 0, char);
    if (mode === 'separator') {
        newInvertBgs.splice(selectedIndex, 0, invert);
    }

    // Keep the cursor on the newly inserted glyph, now at selectedIndex.
    return { separators: newSeparators, invertBgs: newInvertBgs, selectedIndex };
}

/** Whether a glyph can be deleted: caps have no minimum, separators keep at least one. */
export function canDeleteGlyph(separators: string[], mode: GlyphMode): boolean {
    return mode !== 'separator' || separators.length > 1;
}

/** Delete the selected glyph, clamping the cursor into the shortened list. */
export function deleteGlyph(
    separators: string[],
    invertBgs: boolean[],
    selectedIndex: number,
    mode: GlyphMode
): GlyphEdit {
    const newSeparators = separators.filter((_, index) => index !== selectedIndex);
    const newInvertBgs = mode === 'separator'
        ? invertBgs.filter((_, index) => index !== selectedIndex)
        : [];
    const newSelectedIndex = Math.min(selectedIndex, Math.max(0, newSeparators.length - 1));

    return { separators: newSeparators, invertBgs: newInvertBgs, selectedIndex: newSelectedIndex };
}

/** Clear all glyphs. Separators reset to a single right-facing triangle; caps clear to empty. */
export function clearGlyphs(mode: GlyphMode): GlyphEdit {
    if (mode === 'separator') {
        return { separators: ['\uE0B0'], invertBgs: [false], selectedIndex: 0 };
    }

    return { separators: [], invertBgs: [], selectedIndex: 0 };
}

/** A 4-6 digit hex string denotes a valid Unicode code point. */
export function isValidGlyphHex(hex: string): boolean {
    if (hex.length < 4 || hex.length > 6) {
        return false;
    }
    const codePoint = Number.parseInt(hex, 16);
    return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10FFFF;
}

/** Replace the selected glyph (or add the first one when empty) with a custom hex code point. */
export function glyphFromHex(
    separators: string[],
    invertBgs: boolean[],
    selectedIndex: number,
    hex: string
): GlyphEdit | null {
    if (!isValidGlyphHex(hex)) {
        return null;
    }

    const char = String.fromCodePoint(Number.parseInt(hex, 16));
    const newSeparators = [...separators];
    if (separators.length === 0) {
        newSeparators.push(char);
    } else {
        newSeparators[selectedIndex] = char;
    }

    return { separators: newSeparators, invertBgs: [...invertBgs], selectedIndex };
}

/** Toggle the selected separator's background inversion (separator mode only). */
export function toggleInvert(invertBgs: boolean[], selectedIndex: number): boolean[] {
    const next = [...invertBgs];
    next[selectedIndex] = !(next[selectedIndex] ?? false);
    return next;
}

/** Per-glyph label shown in the editor list, e.g. `\uE0B0 - Triangle Right [Inverted]`. */
export function describeGlyph(char: string, index: number, mode: GlyphMode, invertBgs: boolean[]): string {
    const preset = presetsForMode(mode).find((item) => item.char === char);
    const invert = invertBgs[index] ?? false;
    const inversion = mode === 'separator' && invert ? ' [Inverted]' : '';
    if (preset) {
        return `${preset.char} - ${preset.name}${inversion}`;
    }
    const codePoint = char.codePointAt(0) ?? 0;
    const hexCode = codePoint.toString(16).toUpperCase().padStart(4, '0');
    return `${char} - Custom (U+${hexCode})${inversion}`;
}

// --- Menu summaries (shown as sublabels on the main Powerline Setup screen) ---

export function getSeparatorSummary(powerline: PowerlineConfig): string {
    const seps = powerline.separators;
    if (seps.length > 1) {
        return 'multiple';
    }
    const sep = seps[0] ?? '\uE0B0';
    const preset = SEPARATOR_PRESETS.find((item) => item.char === sep);
    return preset ? `${preset.char} - ${preset.name}` : `${sep} - Custom`;
}

export function getCapSummary(powerline: PowerlineConfig, type: 'start' | 'end'): string {
    const caps = type === 'start' ? powerline.startCaps : powerline.endCaps;
    if (caps.length === 0) {
        return 'none';
    }
    if (caps.length > 1) {
        return 'multiple';
    }
    const cap = caps[0];
    if (!cap) {
        return 'none';
    }
    const preset = (type === 'start' ? START_CAP_PRESETS : END_CAP_PRESETS).find((item) => item.char === cap);
    return preset ? `${preset.char} - ${preset.name}` : `${cap} - Custom`;
}

export function getThemeSummary(powerline: PowerlineConfig): string {
    const theme = powerline.theme;
    if (!theme || theme === 'custom') {
        return 'Custom';
    }
    return theme.charAt(0).toUpperCase() + theme.slice(1);
}
