import type { Theme } from '@earendil-works/pi-coding-agent';
import {
    type Component,
    Key,
    matchesKey,
    truncateToWidth,
    visibleWidth
} from '@earendil-works/pi-tui';

/**
 * A selectable list entry. Mirrors ccstatusline's `ListEntry` (List.tsx): a
 * label with an optional dimmed sublabel, an optional description shown below
 * the list while selected, and a disabled flag that skips the row for
 * navigation.
 */
export interface ListEntry<V extends string = string> {
    label: string;
    sublabel?: string;
    disabled?: boolean;
    description?: string;
    value: V;
}

/** A list is a sequence of entries and `'-'` separators. */
export type ListItemInput<V extends string = string> = ListEntry<V> | '-';

export interface ListOptions {
    /** Index (into the selectable entries) highlighted on first render. */
    initialSelection?: number;
    /** Append a `← Back` entry (value `'back'`) after a separator. */
    showBackButton?: boolean;
    /** Wrap top/bottom when navigating past the ends (default true, matching upstream). */
    wrapNavigation?: boolean;
}

const BACK_VALUE = 'back';
const SELECTED_PREFIX = '▶  ';
const UNSELECTED_PREFIX = '   ';

/**
 * Keyboard-driven vertical menu, ported from ccstatusline's Ink `List` to a pi
 * TUI {@link Component}. Chrome is styled through the pi {@link Theme} (accent
 * for the selection, muted for descriptions, dim for disabled/sublabels) so it
 * follows the user's pi colour scheme rather than the status line's own colour
 * level.
 */
export class List<V extends string = string> implements Component {
    private entries: ListItemInput<V | typeof BACK_VALUE>[] = [];
    /** Positions in `entries` that are selectable (non-separator, non-disabled). */
    private selectableIndices: number[] = [];
    /** Cursor as an index into `selectableIndices`. */
    private selected = 0;
    private readonly wrapNavigation: boolean;
    private cachedWidth?: number;
    private cachedLines?: string[];

    onSelect?: (value: V | typeof BACK_VALUE, index: number) => void;
    onSelectionChange?: (value: V | typeof BACK_VALUE, index: number) => void;

    constructor(
        private readonly theme: Theme,
        items: ListItemInput<V>[],
        options: ListOptions = {}
    ) {
        this.wrapNavigation = options.wrapNavigation ?? true;
        this.setItems(items, { showBackButton: options.showBackButton ?? false });
        this.setSelectedIndex(options.initialSelection ?? 0);
    }

    /** Replace the entries, optionally re-appending a back button, preserving a clamped cursor. */
    setItems(items: ListItemInput<V>[], options: { showBackButton?: boolean } = {}): void {
        const withBack: ListItemInput<V | typeof BACK_VALUE>[] = options.showBackButton
            ? [...items, '-', { label: '← Back', value: BACK_VALUE }]
            : [...items];
        this.entries = withBack;
        this.selectableIndices = [];
        this.entries.forEach((entry, index) => {
            if (entry !== '-' && !entry.disabled) {
                this.selectableIndices.push(index);
            }
        });
        this.setSelectedIndex(this.selected);
        this.invalidate();
    }

    /** Clamp and set the cursor (index into the selectable entries). */
    setSelectedIndex(index: number): void {
        const maxIndex = Math.max(0, this.selectableIndices.length - 1);
        this.selected = Math.min(Math.max(0, index), maxIndex);
        this.invalidate();
    }

    getSelectedIndex(): number {
        return this.selected;
    }

    private currentEntry(): ListEntry<V | typeof BACK_VALUE> | undefined {
        const entryIndex = this.selectableIndices[this.selected];
        if (entryIndex === undefined) {
            return undefined;
        }
        const entry = this.entries[entryIndex];
        return entry === '-' ? undefined : entry;
    }

    private emitSelectionChange(): void {
        const entry = this.currentEntry();
        if (entry) {
            this.onSelectionChange?.(entry.value, this.selected);
        }
    }

    handleInput(data: string): void {
        if (this.selectableIndices.length === 0) {
            return;
        }

        if (matchesKey(data, Key.up)) {
            this.selected = this.selected <= 0
                ? (this.wrapNavigation ? this.selectableIndices.length - 1 : 0)
                : this.selected - 1;
            this.emitSelectionChange();
            this.invalidate();
        } else if (matchesKey(data, Key.down)) {
            this.selected = this.selected >= this.selectableIndices.length - 1
                ? (this.wrapNavigation ? 0 : this.selectableIndices.length - 1)
                : this.selected + 1;
            this.emitSelectionChange();
            this.invalidate();
        } else if (matchesKey(data, Key.enter)) {
            const entry = this.currentEntry();
            if (entry) {
                this.onSelect?.(entry.value, this.selected);
            }
        }
    }

    render(width: number): string[] {
        if (this.cachedLines && this.cachedWidth === width) {
            return this.cachedLines;
        }

        const selectedEntryIndex = this.selectableIndices[this.selected];
        const lines: string[] = [];

        for (let i = 0; i < this.entries.length; i++) {
            const entry = this.entries[i];
            if (entry === undefined || entry === '-') {
                lines.push('');
                continue;
            }

            const isSelected = i === selectedEntryIndex;
            const prefix = isSelected ? SELECTED_PREFIX : UNSELECTED_PREFIX;
            const label = entry.sublabel ? `${entry.label} ${entry.sublabel}` : entry.label;
            const text = truncateToWidth(prefix + label, width);

            if (isSelected) {
                lines.push(this.theme.fg('accent', text));
            } else if (entry.disabled) {
                lines.push(this.theme.fg('dim', text));
            } else {
                lines.push(text);
            }
        }

        const current = this.currentEntry();
        if (current?.description) {
            lines.push('');
            for (const wrapped of wrapText(current.description, Math.max(1, width - 2))) {
                lines.push(this.theme.fg('muted', `  ${wrapped}`));
            }
        }

        this.cachedWidth = width;
        this.cachedLines = lines;
        return lines;
    }

    invalidate(): void {
        this.cachedWidth = undefined;
        this.cachedLines = undefined;
    }
}

/** Greedy word-wrap for plain (unstyled) text. */
function wrapText(text: string, width: number): string[] {
    if (width <= 0) {
        return [text];
    }
    const words = text.split(/\s+/).filter((word) => word.length > 0);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
        if (current === '') {
            current = word;
        } else if (visibleWidth(current) + 1 + visibleWidth(word) <= width) {
            current += ` ${word}`;
        } else {
            lines.push(current);
            current = word;
        }
    }
    if (current !== '') {
        lines.push(current);
    }
    return lines.length > 0 ? lines : [''];
}
