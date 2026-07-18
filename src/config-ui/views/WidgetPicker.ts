import type { Theme } from '@earendil-works/pi-coding-agent';
import { Key, matchesKey } from '@earendil-works/pi-tui';

import type { WidgetItemType } from '../../types/Widget';
import {
    filterWidgetCatalog,
    getMatchSegments,
    type WidgetCatalogEntry
} from '../../utils/widgets';

/** Whether the picker is replacing the current widget's type, or adding/inserting a new one. */
export type WidgetPickerAction = 'change' | 'add' | 'insert';

type WidgetPickerLevel = 'category' | 'widget';

interface PickerState {
    level: WidgetPickerLevel;
    selectedCategory: string | null;
    categoryQuery: string;
    widgetQuery: string;
    selectedType: WidgetItemType | null;
}

const ACTION_LABELS: Record<WidgetPickerAction, string> = {
    add: 'Add Widget',
    insert: 'Insert Widget',
    change: 'Change Widget Type'
};

/** True for a single typed character; false for control keys / escape sequences. */
function isPrintable(data: string): boolean {
    if (data.length === 0) {
        return false;
    }
    for (const ch of data) {
        const code = ch.codePointAt(0);
        if (code === undefined || code < 0x20 || code === 0x7f) {
            return false;
        }
    }
    return true;
}

/**
 * Two-level widget picker (category → widget) with fuzzy search, ported from
 * ccstatusline's ItemsEditor picker + its `items-editor/input-handlers`. The
 * category level also supports a top-level "search across all widgets" mode
 * when the user types while browsing categories. Chrome is styled through the
 * pi {@link Theme}; matched search characters are highlighted with `warning`.
 */
export class WidgetPicker {
    private state: PickerState;

    constructor(
        private readonly theme: Theme,
        private readonly catalog: WidgetCatalogEntry[],
        private readonly categories: string[],
        readonly action: WidgetPickerAction,
        initialSelectedType: WidgetItemType | null,
        private readonly onApply: (type: WidgetItemType) => void,
        private readonly onClose: () => void
    ) {
        this.state = this.normalize({
            level: 'category',
            selectedCategory: 'All',
            categoryQuery: '',
            widgetQuery: '',
            selectedType: initialSelectedType
        });
    }

    get actionLabel(): string {
        return ACTION_LABELS[this.action];
    }

    // --- state derivation --------------------------------------------------

    private normalize(state: PickerState): PickerState {
        const selectedCategory = state.selectedCategory && this.categories.includes(state.selectedCategory)
            ? state.selectedCategory
            : (this.categories[0] ?? null);
        const hasTopLevelSearch = state.level === 'category' && state.categoryQuery.trim().length > 0;
        const effectiveCategory = hasTopLevelSearch ? 'All' : (selectedCategory ?? 'All');
        const effectiveQuery = hasTopLevelSearch ? state.categoryQuery : state.widgetQuery;
        const filtered = filterWidgetCatalog(this.catalog, effectiveCategory, effectiveQuery);
        const hasSelected = state.selectedType
            ? filtered.some((entry) => entry.type === state.selectedType)
            : false;
        return {
            ...state,
            selectedCategory,
            selectedType: hasSelected ? state.selectedType : (filtered[0]?.type ?? null)
        };
    }

    private update(partial: Partial<PickerState>): void {
        this.state = this.normalize({ ...this.state, ...partial });
    }

    private view() {
        const selectedCategory = this.state.selectedCategory && this.categories.includes(this.state.selectedCategory)
            ? this.state.selectedCategory
            : (this.categories[0] ?? null);
        const hasTopLevelSearch = this.state.level === 'category' && this.state.categoryQuery.trim().length > 0;
        const topLevelEntries = hasTopLevelSearch
            ? filterWidgetCatalog(this.catalog, 'All', this.state.categoryQuery)
            : [];
        const topLevelSelected = topLevelEntries.find((entry) => entry.type === this.state.selectedType)
            ?? topLevelEntries[0];
        const filteredWidgets = filterWidgetCatalog(this.catalog, selectedCategory ?? 'All', this.state.widgetQuery);
        const selectedEntry = filteredWidgets.find((entry) => entry.type === this.state.selectedType)
            ?? filteredWidgets[0];
        return {
            selectedCategory,
            hasTopLevelSearch,
            topLevelEntries,
            topLevelSelected,
            filteredWidgets,
            selectedEntry
        };
    }

    // --- input -------------------------------------------------------------

    handleInput(data: string): void {
        if (this.state.level === 'category') {
            this.handleCategoryInput(data);
        } else {
            this.handleWidgetInput(data);
        }
    }

    private handleCategoryInput(data: string): void {
        const view = this.view();
        if (matchesKey(data, Key.escape)) {
            if (this.state.categoryQuery.length > 0) {
                this.update({ categoryQuery: '' });
            } else {
                this.onClose();
            }
        } else if (matchesKey(data, Key.enter)) {
            if (view.hasTopLevelSearch) {
                if (view.topLevelSelected) {
                    this.onApply(view.topLevelSelected.type);
                }
            } else if (view.selectedCategory) {
                this.update({ level: 'widget', selectedCategory: view.selectedCategory });
            }
        } else if (matchesKey(data, Key.up) || matchesKey(data, Key.down)) {
            const down = matchesKey(data, Key.down);
            if (view.hasTopLevelSearch) {
                if (view.topLevelEntries.length === 0) {
                    return;
                }
                const next = this.step(
                    view.topLevelEntries.findIndex((entry) => entry.type === this.state.selectedType),
                    view.topLevelEntries.length,
                    down
                );
                this.update({ selectedType: view.topLevelEntries[next]?.type ?? null });
            } else {
                if (this.categories.length === 0) {
                    return;
                }
                const next = this.step(
                    this.categories.findIndex((category) => category === view.selectedCategory),
                    this.categories.length,
                    down
                );
                this.update({ selectedCategory: this.categories[next] ?? null });
            }
        } else if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
            this.update({ categoryQuery: this.state.categoryQuery.slice(0, -1), selectedType: null });
        } else if (isPrintable(data)) {
            this.update({ categoryQuery: this.state.categoryQuery + data, selectedType: null });
        }
    }

    private handleWidgetInput(data: string): void {
        const view = this.view();
        if (matchesKey(data, Key.escape)) {
            if (this.state.widgetQuery.length > 0) {
                this.update({ widgetQuery: '' });
            } else {
                this.update({ level: 'category' });
            }
        } else if (matchesKey(data, Key.enter)) {
            if (view.selectedEntry) {
                this.onApply(view.selectedEntry.type);
            }
        } else if (matchesKey(data, Key.up) || matchesKey(data, Key.down)) {
            if (view.filteredWidgets.length === 0) {
                return;
            }
            const next = this.step(
                view.filteredWidgets.findIndex((entry) => entry.type === this.state.selectedType),
                view.filteredWidgets.length,
                matchesKey(data, Key.down)
            );
            this.update({ selectedType: view.filteredWidgets[next]?.type ?? null });
        } else if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
            this.update({ widgetQuery: this.state.widgetQuery.slice(0, -1), selectedType: null });
        } else if (isPrintable(data)) {
            this.update({ widgetQuery: this.state.widgetQuery + data, selectedType: null });
        }
    }

    /** Wrapping cursor step over `length` items; `current` of -1 is treated as 0. */
    private step(current: number, length: number, down: boolean): number {
        const index = current === -1 ? 0 : current;
        if (down) {
            return index + 1 > length - 1 ? 0 : index + 1;
        }
        return index - 1 < 0 ? length - 1 : index - 1;
    }

    // --- rendering ---------------------------------------------------------

    render(width: number): string[] {
        void width;
        return this.state.level === 'category' ? this.renderCategoryLevel() : this.renderWidgetLevel();
    }

    private renderCategoryLevel(): string[] {
        const { theme } = this;
        const view = this.view();
        const lines: string[] = [];

        if (view.hasTopLevelSearch) {
            lines.push(theme.fg('dim', '↑↓ select widget match, Enter apply, ESC clear/cancel'));
            lines.push(theme.fg('dim', 'Search: ') + theme.fg('accent', this.state.categoryQuery || '(none)'));
            lines.push('');
            if (view.topLevelEntries.length === 0) {
                lines.push(theme.fg('dim', 'No widgets match the search.'));
            } else {
                view.topLevelEntries.forEach((entry, index) => {
                    lines.push(this.renderEntry(entry, this.state.categoryQuery, entry.type === view.topLevelSelected?.type, index));
                });
                if (view.topLevelSelected) {
                    lines.push('', theme.fg('muted', `  ${view.topLevelSelected.description}`));
                }
            }
            return lines;
        }

        lines.push(theme.fg('dim', '↑↓ select category, type to search all widgets, Enter continue, ESC cancel'));
        lines.push(theme.fg('dim', 'Search: ') + theme.fg('accent', this.state.categoryQuery || '(none)'));
        lines.push('');
        if (this.categories.length === 0) {
            lines.push(theme.fg('dim', 'No categories available.'));
        } else {
            this.categories.forEach((category, index) => {
                const selected = category === view.selectedCategory;
                const text = `${selected ? '▶ ' : '  '}${index + 1}. ${category}`;
                lines.push(selected ? theme.fg('accent', text) : text);
            });
            if (view.selectedCategory === 'All') {
                lines.push('', theme.fg('muted', '  Search across all widget categories.'));
            }
        }
        return lines;
    }

    private renderWidgetLevel(): string[] {
        const { theme } = this;
        const view = this.view();
        const lines: string[] = [];
        lines.push(theme.fg('dim', '↑↓ select widget, type to search widgets, Enter apply, ESC back'));
        lines.push(
            theme.fg('dim', `Category: ${view.selectedCategory ?? '(none)'} | Search: `)
            + theme.fg('accent', this.state.widgetQuery || '(none)')
        );
        lines.push('');
        if (view.filteredWidgets.length === 0) {
            lines.push(theme.fg('dim', 'No widgets match the current category/search.'));
            return lines;
        }
        view.filteredWidgets.forEach((entry, index) => {
            lines.push(this.renderEntry(entry, this.state.widgetQuery, entry.type === view.selectedEntry?.type, index));
        });
        if (view.selectedEntry) {
            lines.push('', theme.fg('muted', `  ${view.selectedEntry.description}`));
        }
        return lines;
    }

    private renderEntry(entry: WidgetCatalogEntry, query: string, selected: boolean, index: number): string {
        const { theme } = this;
        const prefix = `${selected ? '▶ ' : '  '}${index + 1}. `;
        if (selected) {
            return theme.fg('accent', prefix + entry.displayName);
        }
        const name = getMatchSegments(entry.displayName, query)
            .map((segment) => (segment.matched ? theme.fg('warning', segment.text) : segment.text))
            .join('');
        return prefix + name;
    }
}
