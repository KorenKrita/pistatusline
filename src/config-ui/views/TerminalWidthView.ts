import { Key, matchesKey, wrapTextWithAnsi } from '@earendil-works/pi-tui';

import type { FlexMode } from '../../types/FlexMode';
import { List, type ListItemInput } from '../components/List';
import { isPrintable } from '../input-guards';
import type { ConfigHost, ConfigView } from '../types';

const SUBTITLE =
    'These settings affect where long lines are truncated, and where '
    + 'right-alignment occurs when using flex separators';
const NOTE =
    'The terminal width is detected heuristically; notices like the '
    + 'auto-compact message can still push a long status line to wrap, so it '
    + 'is truncated to leave headroom.';

/** The flex modes in menu order. */
export const TERMINAL_WIDTH_OPTIONS: FlexMode[] = ['full', 'full-minus-40', 'full-until-compact'];

/** Index of the active flex mode in {@link TERMINAL_WIDTH_OPTIONS}, or 0. */
export function getTerminalWidthSelectionIndex(selectedOption: FlexMode): number {
    const index = TERMINAL_WIDTH_OPTIONS.indexOf(selectedOption);
    return index >= 0 ? index : 0;
}

/** Validate a compact-threshold entry; returns an error message or `null`. */
export function validateCompactThresholdInput(value: string): string | null {
    const parsed = parseInt(value, 10);
    if (isNaN(parsed)) {
        return 'Please enter a valid number';
    }
    if (parsed < 1 || parsed > 99) {
        return `Value must be between 1 and 99 (you entered ${parsed})`;
    }
    return null;
}

export function buildTerminalWidthItems(
    selectedOption: FlexMode,
    compactThreshold: number
): ListItemInput<FlexMode>[] {
    return [
        {
            value: 'full',
            label: 'Full width always',
            sublabel: selectedOption === 'full' ? '(active)' : undefined,
            description:
                'Uses the full terminal width, leaving only a small padding. If '
                + 'extra notices appear in the terminal, a long status line may wrap.'
        },
        {
            value: 'full-minus-40',
            label: 'Full width minus 40',
            sublabel: selectedOption === 'full-minus-40' ? '(active)' : '(default)',
            description:
                'Leaves a 40-column gap on the right so the status line keeps room '
                + 'for the auto-compact notice and does not wrap. May leave unused space.'
        },
        {
            value: 'full-until-compact',
            label: 'Full width until compact',
            sublabel: selectedOption === 'full-until-compact'
                ? `(threshold ${compactThreshold}%, active)`
                : `(threshold ${compactThreshold}%)`,
            description:
                `Uses the full width until context usage reaches ${compactThreshold}%, `
                + 'then leaves a 40-column gap to make room for the auto-compact notice.'
        }
    ];
}

/**
 * Terminal Width screen, ported from ccstatusline's `TerminalWidthMenu`. Lists
 * the three flex modes and, when `full-until-compact` is chosen, opens an
 * inline numeric editor for the compact threshold (1-99). Settings are the
 * single source of truth: the active flex mode drives the `(active)` marker and
 * the selected mode is committed immediately on selection.
 */
export class TerminalWidthView implements ConfigView {
    private readonly list: List<FlexMode>;
    private lastSignature: string;

    private editingThreshold = false;
    private thresholdInput: string;
    private validationError: string | null = null;

    constructor(private readonly host: ConfigHost) {
        const settings = host.getSettings();
        this.thresholdInput = String(settings.compactThreshold);
        this.lastSignature = this.signature();
        this.list = new List<FlexMode>(
            host.theme,
            buildTerminalWidthItems(settings.flexMode, settings.compactThreshold),
            {
                initialSelection: getTerminalWidthSelectionIndex(settings.flexMode),
                showBackButton: true,
                wrapNavigation: true
            }
        );
        this.list.onSelect = (value) => this.onSelect(value);
    }

    private signature(): string {
        const settings = this.host.getSettings();
        return `${settings.flexMode}|${settings.compactThreshold}`;
    }

    private onSelect(value: FlexMode | 'back'): void {
        if (value === 'back') {
            this.host.navigate('terminalConfig');
            return;
        }
        // Set the editing flags before committing so a synchronous render reflects them.
        if (value === 'full-until-compact') {
            this.thresholdInput = String(this.host.getSettings().compactThreshold);
            this.validationError = null;
            this.editingThreshold = true;
        }
        const settings = this.host.getSettings();
        this.host.setSettings({ ...settings, flexMode: value });
    }

    private syncItems(): void {
        const signature = this.signature();
        if (signature !== this.lastSignature) {
            this.lastSignature = signature;
            const settings = this.host.getSettings();
            this.list.setItems(
                buildTerminalWidthItems(settings.flexMode, settings.compactThreshold),
                { showBackButton: true }
            );
        }
    }

    render(width: number): string[] {
        this.syncItems();

        const { theme } = this.host;
        const safeWidth = Math.max(1, width);
        const lines: string[] = [theme.bold('Terminal Width'), ''];
        for (const wrapped of wrapTextWithAnsi(SUBTITLE, safeWidth)) {
            lines.push(wrapped);
        }
        for (const wrapped of wrapTextWithAnsi(NOTE, safeWidth)) {
            lines.push(theme.fg('dim', wrapped));
        }
        lines.push('');

        if (this.editingThreshold) {
            lines.push(`Enter compact threshold (1-99): ${this.thresholdInput}%`);
            lines.push(
                this.validationError
                    ? theme.fg('error', this.validationError)
                    : theme.fg('dim', 'Press Enter to confirm, ESC to cancel')
            );
            return lines;
        }

        lines.push(...this.list.render(width));
        return lines;
    }

    handleInput(data: string): void {
        if (this.editingThreshold) {
            this.handleThresholdInput(data);
            return;
        }
        if (matchesKey(data, Key.escape)) {
            this.host.navigate('terminalConfig');
            return;
        }
        this.list.handleInput(data);
    }

    private handleThresholdInput(data: string): void {
        if (matchesKey(data, Key.enter)) {
            const error = validateCompactThresholdInput(this.thresholdInput);
            if (error) {
                this.validationError = error;
                this.host.requestRender();
                return;
            }
            const value = parseInt(this.thresholdInput, 10);
            this.editingThreshold = false;
            this.validationError = null;
            const settings = this.host.getSettings();
            this.host.setSettings({
                ...settings,
                flexMode: 'full-until-compact',
                compactThreshold: value
            });
            return;
        }
        if (matchesKey(data, Key.escape)) {
            this.thresholdInput = String(this.host.getSettings().compactThreshold);
            this.editingThreshold = false;
            this.validationError = null;
            this.host.requestRender();
            return;
        }
        if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
            this.thresholdInput = this.thresholdInput.slice(0, -1);
            this.validationError = null;
            this.host.requestRender();
            return;
        }
        if (isPrintable(data) && /^\d$/.test(data)) {
            const next = this.thresholdInput + data;
            if (next.length <= 2) {
                this.thresholdInput = next;
                this.validationError = null;
                this.host.requestRender();
            }
        }
    }

    invalidate(): void {
        this.list.invalidate();
    }
}
