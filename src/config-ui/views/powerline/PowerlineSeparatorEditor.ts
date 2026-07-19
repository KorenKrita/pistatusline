import type { Theme } from '@earendil-works/pi-coding-agent';
import { Key, matchesKey } from '@earendil-works/pi-tui';

import { isPrintable } from '../../input-guards';
import type { ConfigHost } from '../../types';
import {
    addGlyph,
    canDeleteGlyph,
    clearGlyphs,
    cyclePreset,
    deleteGlyph,
    describeGlyph,
    type GlyphEdit,
    type GlyphMode,
    glyphFromHex,
    insertGlyph,
    readGlyphs,
    toggleInvert,
    writeGlyphs
} from './glyphs';

const TITLES: Record<GlyphMode, string> = {
    separator: 'Powerline Separator Configuration',
    startCap: 'Powerline Start Cap Configuration',
    endCap: 'Powerline End Cap Configuration'
};

/**
 * Glyph-list editor for a Powerline separator / start-cap / end-cap array,
 * ported from ccstatusline's `PowerlineSeparatorEditor` (one component driven by
 * three modes). This is an internal sub-component of {@link PowerlineSetupView}
 * — not a routable {@link ConfigView} — mirroring how {@link ItemsEditorView}
 * hosts its `WidgetPicker`. All list arithmetic lives in `./glyphs`; this class
 * only maps keys to those pure transforms, writes the result through the host,
 * and renders. Selection chrome uses `accent` to match the port's other
 * hand-rendered lists.
 */
export class PowerlineSeparatorEditor {
    private selectedIndex = 0;
    /** `null` when not entering a hex code; otherwise the accumulated hex digits. */
    private hexInput: string | null = null;

    constructor(
        private readonly host: ConfigHost,
        private readonly mode: GlyphMode,
        private readonly onBack: () => void
    ) {}

    private glyphs(): { separators: string[]; invertBgs: boolean[] } {
        return readGlyphs(this.host.getSettings().powerline, this.mode);
    }

    /** Write a glyph array (and, for separators, its inversion flags) back through the host. */
    private commit(separators: string[], invertBgs: boolean[], selectedIndex: number): void {
        const settings = this.host.getSettings();
        const powerline = writeGlyphs(settings.powerline, this.mode, separators, invertBgs);
        this.host.setSettings({ ...settings, powerline });
        this.selectedIndex = selectedIndex;
    }

    private applyEdit(edit: GlyphEdit): void {
        this.commit(edit.separators, edit.invertBgs, edit.selectedIndex);
    }

    // --- input -------------------------------------------------------------

    handleInput(data: string): void {
        if (this.hexInput !== null) {
            this.handleHexInput(data);
            return;
        }
        this.handleNormalInput(data);
    }

    private handleNormalInput(data: string): void {
        if (matchesKey(data, Key.escape)) {
            this.onBack();
            return;
        }

        const { separators, invertBgs } = this.glyphs();
        const count = separators.length;
        if (this.selectedIndex >= count) {
            this.selectedIndex = Math.max(0, count - 1);
        }

        if (matchesKey(data, Key.up) && count > 0) {
            this.selectedIndex = this.selectedIndex - 1 < 0 ? count - 1 : this.selectedIndex - 1;
        } else if (matchesKey(data, Key.down) && count > 0) {
            this.selectedIndex = this.selectedIndex + 1 > count - 1 ? 0 : this.selectedIndex + 1;
        } else if ((matchesKey(data, Key.left) || matchesKey(data, Key.right)) && count > 0) {
            const direction = matchesKey(data, Key.right) ? 'right' : 'left';
            this.applyEdit(cyclePreset(separators, invertBgs, this.selectedIndex, this.mode, direction));
        } else if (data === 'a' || data === 'A') {
            this.applyEdit(addGlyph(separators, invertBgs, this.selectedIndex, this.mode));
        } else if (data === 'i' || data === 'I') {
            this.applyEdit(insertGlyph(separators, invertBgs, this.selectedIndex, this.mode));
        } else if ((data === 'd' || data === 'D') && canDeleteGlyph(separators, this.mode)) {
            this.applyEdit(deleteGlyph(separators, invertBgs, this.selectedIndex, this.mode));
        } else if (data === 'c' || data === 'C') {
            this.applyEdit(clearGlyphs(this.mode));
        } else if (data === 'h' || data === 'H') {
            this.hexInput = '';
        } else if ((data === 't' || data === 'T') && this.mode === 'separator') {
            this.commit(separators, toggleInvert(invertBgs, this.selectedIndex), this.selectedIndex);
        }
    }

    private handleHexInput(data: string): void {
        if (matchesKey(data, Key.up) || matchesKey(data, Key.down)) {
            return;
        }
        if (matchesKey(data, Key.escape)) {
            this.hexInput = null;
            return;
        }
        if (matchesKey(data, Key.enter)) {
            const { separators, invertBgs } = this.glyphs();
            const edit = glyphFromHex(separators, invertBgs, this.selectedIndex, this.hexInput ?? '');
            if (edit) {
                this.applyEdit(edit);
                this.hexInput = null;
            }
            return;
        }
        if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
            this.hexInput = (this.hexInput ?? '').slice(0, -1);
            return;
        }
        if (isPrintable(data) && (this.hexInput ?? '').length < 6) {
            const upper = data.toUpperCase();
            if (/^[0-9A-F]$/.test(upper)) {
                this.hexInput = (this.hexInput ?? '') + upper;
            }
        }
    }

    // --- rendering ---------------------------------------------------------

    render(width: number): string[] {
        void width;
        const { theme } = this.host;
        const { separators, invertBgs } = this.glyphs();
        const lines: string[] = [theme.bold(TITLES[this.mode])];

        if (this.hexInput !== null) {
            lines.push(...this.renderHexPrompt(theme, separators.length));
            return lines;
        }

        lines.push('', theme.fg('dim', this.helpText(separators)), '');

        if (separators.length === 0) {
            lines.push(theme.fg('dim', "(none configured - press 'a' to add)"));
            return lines;
        }

        if (this.selectedIndex >= separators.length) {
            this.selectedIndex = Math.max(0, separators.length - 1);
        }
        separators.forEach((sep, index) => {
            const isSelected = index === this.selectedIndex;
            const marker = isSelected ? '▶  ' : '   ';
            const text = `${marker}${index + 1}: ${describeGlyph(sep, index, this.mode, invertBgs)}`;
            lines.push(isSelected ? theme.fg('accent', text) : text);
        });
        return lines;
    }

    private helpText(separators: string[]): string {
        const del = canDeleteGlyph(separators, this.mode) ? ', (d)elete' : '';
        const invert = this.mode === 'separator' ? ', (t)oggle invert' : '';
        return `↑↓ select, ← → cycle, (a)dd, (i)nsert${del}, (c)lear, (h)ex${invert}, ESC back`;
    }

    private renderHexPrompt(theme: Theme, count: number): string[] {
        const input = this.hexInput ?? '';
        const target = this.mode === 'separator' ? 'separator' : 'cap';
        const suffix = count > 0 ? ` ${this.selectedIndex + 1}` : '';
        const pad = input.length < 6 ? '_'.repeat(6 - input.length) : '';
        return [
            '',
            `Enter hex code (4-6 digits) for ${target}${suffix}:`,
            `U+${input}${theme.fg('dim', pad)}`,
            theme.fg('dim', 'Enter 4-6 hex digits (0-9, A-F) for a Unicode code point, then press Enter. ESC to cancel.'),
            theme.fg('dim', 'Examples: E0B0 (powerline), 1F984 (🦄), 2764 (❤)')
        ];
    }
}
