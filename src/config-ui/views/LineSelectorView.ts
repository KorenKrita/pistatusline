import { Key, matchesKey } from '@earendil-works/pi-tui';

import type { WidgetItem } from '../../types/Widget';
import { Confirm } from '../components/Confirm';
import { List, type ListItemInput } from '../components/List';
import type { ConfigHost, ConfigView } from '../types';

/**
 * Which flavour of the line list this is. `edit` picks a line to edit its
 * widgets (allows appending/deleting/moving lines); `colors` picks a line to
 * edit its colours (read-only list, blocked entirely when a Powerline theme is
 * managing colours). Mirrors ccstatusline's single `LineSelector` component
 * driven by the `allowEditing` / `blockIfPowerlineActive` props.
 */
export type LineSelectorMode = 'edit' | 'colors';

/** `(3 widgets)` / `(1 widget)` / `(empty)` — matches upstream's pluralize output. */
function widgetCountLabel(count: number): string {
    if (count === 0) {
        return '(empty)';
    }
    return `(${count} widget${count === 1 ? '' : 's'})`;
}

/**
 * Line picker screen. Ported from ccstatusline's `LineSelector`. Reads the live
 * working `lines` from the host and mutates them through `setSettings`, so the
 * preview above updates as lines are added/removed/reordered.
 */
export class LineSelectorView implements ConfigView {
    private readonly list: List<string>;
    private moveMode = false;
    private confirm: Confirm | null = null;
    private signature = '';

    constructor(
        private readonly host: ConfigHost,
        private readonly mode: LineSelectorMode
    ) {
        this.list = new List<string>(host.theme, this.buildItems(), {
            initialSelection: host.getMenuSelection('lines'),
            showBackButton: true,
            wrapNavigation: true
        });
        this.list.onSelectionChange = (_value, index) => host.setMenuSelection('lines', index);
        this.list.onSelect = (value) => this.onSelect(value);
        this.signature = this.linesSignature();
    }

    // --- derived state -----------------------------------------------------

    private get lines(): WidgetItem[][] {
        return this.host.getSettings().lines;
    }

    private get allowEditing(): boolean {
        return this.mode === 'edit';
    }

    private get title(): string {
        return this.mode === 'edit' ? 'Select Line to Edit Items' : 'Select Line to Edit Colors';
    }

    /** True when a Powerline theme owns colours, so the colours screen is unavailable. */
    private isThemeManaged(): boolean {
        if (this.mode !== 'colors') {
            return false;
        }
        const { powerline } = this.host.getSettings();
        return powerline.enabled && Boolean(powerline.theme) && powerline.theme !== 'custom';
    }

    private linesSignature(): string {
        return `${this.lines.length}|${this.lines.map((line) => line.length).join(',')}`;
    }

    private buildItems(): ListItemInput<string>[] {
        return this.lines.map((line, index) => ({
            label: `☰ Line ${index + 1}`,
            sublabel: widgetCountLabel(line.length),
            value: String(index)
        }));
    }

    /** Rebuild the list only when the line count/contents changed since the last render. */
    private syncItems(): void {
        const signature = this.linesSignature();
        if (signature !== this.signature) {
            this.signature = signature;
            const previous = this.list.getSelectedIndex();
            this.list.setItems(this.buildItems(), { showBackButton: true });
            this.list.setSelectedIndex(previous);
        }
    }

    // --- rendering ---------------------------------------------------------

    render(width: number): string[] {
        if (this.isThemeManaged()) {
            return this.renderThemeManaged();
        }
        this.syncItems();
        if (this.confirm) {
            return this.renderDeleteConfirm(width);
        }
        if (this.moveMode) {
            return this.renderMoveMode();
        }

        const { theme } = this.host;
        const lines: string[] = [];
        lines.push(theme.bold(this.title));
        lines.push(theme.fg('muted', 'Choose which status line to configure'));
        lines.push(theme.fg('dim', this.helpText()));
        lines.push('');
        lines.push(...this.list.render(width));
        return lines;
    }

    private helpText(): string {
        if (!this.allowEditing) {
            return 'ESC to go back';
        }
        return this.lines.length > 1
            ? '(a) to append new line, (d) to delete line, (m) to move line, ESC to go back'
            : '(a) to append new line, ESC to go back';
    }

    private renderThemeManaged(): string[] {
        const { theme } = this.host;
        const powerlineTheme = this.host.getSettings().powerline.theme ?? '';
        const themeName = powerlineTheme.charAt(0).toUpperCase() + powerlineTheme.slice(1);
        return [
            theme.bold(this.title),
            '',
            theme.fg('warning', `⚠ Colors are currently managed by the Powerline theme: ${themeName}`),
            '',
            theme.fg('dim', 'To customize colors, either:'),
            theme.fg('dim', "  • Change to 'Custom' theme in Powerline Configuration → Themes"),
            theme.fg('dim', '  • Disable Powerline mode in Powerline Configuration'),
            '',
            theme.fg('muted', 'Press any key to go back...')
        ];
    }

    private renderMoveMode(): string[] {
        const { theme } = this.host;
        const selected = this.list.getSelectedIndex();
        const lines: string[] = [];
        lines.push(`${theme.bold(this.title)}  ${theme.fg('accent', '[MOVE MODE]')}`);
        lines.push(theme.fg('muted', 'Choose which status line to configure'));
        lines.push(theme.fg('dim', '↑↓ to move line, ESC or Enter to exit move mode'));
        lines.push('');
        this.lines.forEach((line, index) => {
            const isSelected = index === selected;
            const marker = isSelected ? '◆  ' : '   ';
            const text = `${marker}☰ Line ${index + 1} ${widgetCountLabel(line.length)}`;
            lines.push(isSelected ? theme.fg('accent', text) : text);
        });
        return lines;
    }

    private renderDeleteConfirm(width: number): string[] {
        const { theme } = this.host;
        const index = this.list.getSelectedIndex();
        const count = this.lines[index]?.length ?? 0;
        const suffix = count > 0 ? `${count} widget${count === 1 ? '' : 's'}` : 'empty';
        const lines: string[] = [];
        lines.push(`${theme.bold(`☰ Line ${index + 1}`)} ${theme.fg('dim', `(${suffix})`)}`);
        lines.push(theme.bold('Are you sure you want to delete line?'));
        lines.push('');
        lines.push(...(this.confirm?.render(width) ?? []));
        return lines;
    }

    // --- input -------------------------------------------------------------

    handleInput(data: string): void {
        // Theme-managed colours screen: any key returns to the main menu.
        if (this.isThemeManaged()) {
            this.host.navigate('main');
            return;
        }
        if (this.confirm) {
            this.confirm.handleInput(data);
            return;
        }
        if (this.moveMode) {
            this.handleMoveInput(data);
            return;
        }

        if (this.allowEditing) {
            if (data === 'a') {
                this.appendLine();
                return;
            }
            if (data === 'd') {
                this.startDelete();
                return;
            }
            if (data === 'm') {
                this.startMove();
                return;
            }
        }

        if (matchesKey(data, Key.escape)) {
            this.host.navigate('main');
            return;
        }
        this.list.handleInput(data);
    }

    private handleMoveInput(data: string): void {
        const length = this.lines.length;
        if (matchesKey(data, Key.up) && length > 1) {
            const index = this.list.getSelectedIndex();
            this.swapLines(index, index - 1 < 0 ? length - 1 : index - 1);
        } else if (matchesKey(data, Key.down) && length > 1) {
            const index = this.list.getSelectedIndex();
            this.swapLines(index, index + 1 > length - 1 ? 0 : index + 1);
        } else if (matchesKey(data, Key.escape) || matchesKey(data, Key.enter)) {
            this.moveMode = false;
            this.host.requestRender();
        }
    }

    // --- navigation + mutation --------------------------------------------

    private onSelect(value: string | 'back'): void {
        if (value === 'back') {
            this.host.navigate('main');
            return;
        }
        this.host.setSelectedLine(Number(value));
        this.host.navigate(this.mode === 'edit' ? 'items' : 'colors');
    }

    private appendLine(): void {
        const newLines = [...this.lines, []];
        this.applyLines(newLines, newLines.length - 1);
    }

    private startDelete(): void {
        if (this.lines.length <= 1) {
            return;
        }
        this.confirm = new Confirm(
            this.host.theme,
            () => {
                this.deleteLine(this.list.getSelectedIndex());
                this.confirm = null;
                this.host.requestRender();
            },
            () => {
                this.confirm = null;
                this.host.requestRender();
            }
        );
        this.host.requestRender();
    }

    private deleteLine(index: number): void {
        if (this.lines.length <= 1) {
            return;
        }
        const newLines = [...this.lines];
        newLines.splice(index, 1);
        this.applyLines(newLines, Math.max(0, index - 1));
    }

    private startMove(): void {
        if (this.lines.length <= 1) {
            return;
        }
        this.moveMode = true;
        this.host.requestRender();
    }

    private swapLines(a: number, b: number): void {
        const newLines = [...this.lines];
        const first = newLines[a];
        const second = newLines[b];
        if (first && second) {
            newLines[a] = second;
            newLines[b] = first;
        }
        this.applyLines(newLines, b);
    }

    /** Commit new lines to the working settings and refresh the list + saved selection. */
    private applyLines(newLines: WidgetItem[][], selection: number): void {
        const settings = this.host.getSettings();
        this.host.setSettings({ ...settings, lines: newLines });
        this.signature = this.linesSignature();
        this.list.setItems(this.buildItems(), { showBackButton: true });
        this.list.setSelectedIndex(selection);
        this.host.setMenuSelection('lines', this.list.getSelectedIndex());
    }

    invalidate(): void {
        this.list.invalidate();
        this.confirm?.invalidate();
    }
}
