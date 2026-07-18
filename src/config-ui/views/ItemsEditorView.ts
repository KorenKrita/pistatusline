import { randomUUID } from 'node:crypto';

import type { Theme } from '@earendil-works/pi-coding-agent';
import { Key, matchesKey } from '@earendil-works/pi-tui';

import type { WidgetEditorDisplay, WidgetItem, WidgetItemType } from '../../types/Widget';
import { getBackgroundColorsForPowerline } from '../../utils/colors';
import { canDetectTerminalWidth } from '../../utils/terminal';
import {
    getWidget,
    getWidgetCatalog,
    getWidgetCatalogCategories
} from '../../utils/widgets';
import { Confirm } from '../components/Confirm';
import type { ConfigHost, ConfigView } from '../types';

import { WidgetPicker, type WidgetPickerAction } from './WidgetPicker';

/** Characters cycled by Space when a manual separator widget is selected. */
const SEPARATOR_CHARS = ['|', '-', ',', ' '];

/**
 * Widget editor for a single status line. Ported from ccstatusline's
 * `ItemsEditor` + its `items-editor/input-handlers`. Supports reordering,
 * adding/inserting/cloning/deleting widgets via the {@link WidgetPicker},
 * clearing the line, cycling separators, toggling raw value / merge /
 * exclude-align, and per-widget custom keybinds that resolve inline (upstream's
 * modal `renderEditor` path is intentionally cut in this port).
 */
export class ItemsEditorView implements ConfigView {
    private selectedIndex = 0;
    private moveMode = false;
    private picker: WidgetPicker | null = null;
    private clearConfirm: Confirm | null = null;

    constructor(private readonly host: ConfigHost) {}

    // --- derived state -----------------------------------------------------

    private get widgets(): WidgetItem[] {
        return this.host.getSettings().lines[this.host.getSelectedLine()] ?? [];
    }

    private get lineNumber(): number {
        return this.host.getSelectedLine() + 1;
    }

    private onUpdate(newWidgets: WidgetItem[]): void {
        const settings = this.host.getSettings();
        const line = this.host.getSelectedLine();
        const newLines = [...settings.lines];
        newLines[line] = newWidgets;
        this.host.setSettings({ ...settings, lines: newLines });
    }

    private isMergedIntoPrevious(index: number): boolean {
        if (index <= 0) {
            return false;
        }
        return Boolean(this.widgets[index - 1]?.merge);
    }

    private canExcludeAlign(): boolean {
        const settings = this.host.getSettings();
        const current = this.widgets[this.selectedIndex];
        return Boolean(current)
            && current!.type !== 'separator'
            && current!.type !== 'flex-separator'
            && settings.powerline.enabled
            && settings.powerline.autoAlign
            && !this.isMergedIntoPrevious(this.selectedIndex);
    }

    /** A unique-ish background colour for a new widget in Powerline (non-custom-theme) mode. */
    private getUniqueBackgroundColor(insertIndex: number): string | undefined {
        const settings = this.host.getSettings();
        if (!settings.powerline.enabled || settings.powerline.theme === 'custom') {
            return undefined;
        }
        const bgColors = getBackgroundColorsForPowerline();
        const widgets = this.widgets;
        const prevBg = insertIndex > 0 ? widgets[insertIndex - 1]?.backgroundColor : undefined;
        const nextBg = insertIndex < widgets.length ? widgets[insertIndex]?.backgroundColor : undefined;
        const available = bgColors.filter((color) => color !== prevBg && color !== nextBg);
        if (available.length > 0) {
            return available[Math.floor(Math.random() * available.length)];
        }
        return bgColors.find((color) => color !== prevBg) ?? bgColors[0];
    }

    // --- input -------------------------------------------------------------

    handleInput(data: string): void {
        if (this.clearConfirm) {
            this.clearConfirm.handleInput(data);
            return;
        }
        if (this.picker) {
            this.picker.handleInput(data);
            this.host.requestRender();
            return;
        }
        if (this.moveMode) {
            this.handleMoveInput(data);
            return;
        }
        this.handleNormalInput(data);
    }

    private handleMoveInput(data: string): void {
        const count = this.widgets.length;
        if (matchesKey(data, Key.up) && count > 1) {
            const target = this.selectedIndex - 1 < 0 ? count - 1 : this.selectedIndex - 1;
            this.swapWidgets(this.selectedIndex, target);
            this.selectedIndex = target;
        } else if (matchesKey(data, Key.down) && count > 1) {
            const target = this.selectedIndex + 1 > count - 1 ? 0 : this.selectedIndex + 1;
            this.swapWidgets(this.selectedIndex, target);
            this.selectedIndex = target;
        } else if (matchesKey(data, Key.escape) || matchesKey(data, Key.enter)) {
            this.moveMode = false;
        }
        this.host.requestRender();
    }

    private handleNormalInput(data: string): void {
        const widgets = this.widgets;
        const count = widgets.length;

        if (matchesKey(data, Key.up) && count > 0) {
            this.selectedIndex = this.selectedIndex - 1 < 0 ? count - 1 : this.selectedIndex - 1;
        } else if (matchesKey(data, Key.down) && count > 0) {
            this.selectedIndex = this.selectedIndex + 1 > count - 1 ? 0 : this.selectedIndex + 1;
        } else if ((matchesKey(data, Key.left) || matchesKey(data, Key.right)) && count > 0) {
            this.openWidgetPicker('change');
        } else if (matchesKey(data, Key.enter) && count > 0) {
            this.moveMode = true;
        } else if (data === 'a') {
            this.openWidgetPicker('add');
        } else if (data === 'i') {
            this.openWidgetPicker('insert');
        } else if (data === 'd' && count > 0) {
            const newWidgets = widgets.filter((_, index) => index !== this.selectedIndex);
            this.onUpdate(newWidgets);
            if (this.selectedIndex >= newWidgets.length && this.selectedIndex > 0) {
                this.selectedIndex -= 1;
            }
        } else if (data === 'k' && count > 0) {
            this.cloneWidget();
        } else if (data === 'c' && count > 0) {
            this.startClear();
        } else if (data === ' ' && count > 0) {
            this.cycleSeparator();
        } else if (data === 'r' && count > 0) {
            this.toggleRawValue();
        } else if (data === 'm' && count > 0) {
            this.cycleMerge();
        } else if (data === 'x' && count > 0) {
            this.toggleExcludeAlign();
        } else if (matchesKey(data, Key.escape)) {
            this.host.navigate('lines');
            return;
        } else if (count > 0) {
            this.handleCustomKeybind(data);
        }
        this.host.requestRender();
    }

    // --- mutations ---------------------------------------------------------

    private swapWidgets(a: number, b: number): void {
        const widgets = [...this.widgets];
        const first = widgets[a];
        const second = widgets[b];
        if (first && second) {
            widgets[a] = second;
            widgets[b] = first;
        }
        this.onUpdate(widgets);
    }

    private openWidgetPicker(action: WidgetPickerAction): void {
        const settings = this.host.getSettings();
        const catalog = getWidgetCatalog(settings);
        if (catalog.length === 0) {
            return;
        }
        const categories = ['All', ...getWidgetCatalogCategories(catalog)];
        const currentType = this.widgets[this.selectedIndex]?.type;
        const initialSelectedType = action === 'change' ? (currentType ?? null) : null;
        this.picker = new WidgetPicker(
            this.host.theme,
            catalog,
            categories,
            action,
            initialSelectedType,
            (type) => this.applyWidgetPickerSelection(type),
            () => {
                this.picker = null;
                this.host.requestRender();
            }
        );
        this.host.requestRender();
    }

    private applyWidgetPickerSelection(type: WidgetItemType): void {
        const picker = this.picker;
        if (!picker) {
            return;
        }
        const widgets = this.widgets;

        if (picker.action === 'change') {
            const current = widgets[this.selectedIndex];
            if (current) {
                const newWidgets = [...widgets];
                newWidgets[this.selectedIndex] = { ...current, type };
                this.onUpdate(newWidgets);
            }
        } else {
            const insertIndex = picker.action === 'add'
                ? (widgets.length > 0 ? this.selectedIndex + 1 : 0)
                : this.selectedIndex;
            const backgroundColor = this.getUniqueBackgroundColor(insertIndex);
            const newWidget: WidgetItem = {
                id: randomUUID(),
                type,
                ...(backgroundColor ? { backgroundColor } : {})
            };
            const newWidgets = [...widgets];
            newWidgets.splice(insertIndex, 0, newWidget);
            this.onUpdate(newWidgets);
            this.selectedIndex = insertIndex;
        }

        this.picker = null;
        this.host.requestRender();
    }

    private cloneWidget(): void {
        const widgets = this.widgets;
        const source = widgets[this.selectedIndex];
        if (!source) {
            return;
        }
        const insertIndex = this.selectedIndex + 1;
        const newBg = this.getUniqueBackgroundColor(insertIndex);
        const clone: WidgetItem = {
            ...source,
            id: randomUUID(),
            ...(source.metadata ? { metadata: { ...source.metadata } } : {}),
            ...(newBg ? { backgroundColor: newBg } : {})
        };
        const newWidgets = [...widgets.slice(0, insertIndex), clone, ...widgets.slice(insertIndex)];
        this.onUpdate(newWidgets);
        this.selectedIndex = insertIndex;
    }

    private startClear(): void {
        this.clearConfirm = new Confirm(
            this.host.theme,
            () => {
                this.onUpdate([]);
                this.selectedIndex = 0;
                this.clearConfirm = null;
                this.host.requestRender();
            },
            () => {
                this.clearConfirm = null;
                this.host.requestRender();
            }
        );
        this.host.requestRender();
    }

    private cycleSeparator(): void {
        const widgets = this.widgets;
        const current = widgets[this.selectedIndex];
        if (current?.type !== 'separator') {
            return;
        }
        const currentChar = current.character ?? '|';
        const index = SEPARATOR_CHARS.indexOf(currentChar);
        const nextChar = SEPARATOR_CHARS[(index + 1) % SEPARATOR_CHARS.length] ?? '|';
        const newWidgets = [...widgets];
        newWidgets[this.selectedIndex] = { ...current, character: nextChar };
        this.onUpdate(newWidgets);
    }

    private toggleRawValue(): void {
        const widgets = this.widgets;
        const current = widgets[this.selectedIndex];
        if (!current || current.type === 'separator' || current.type === 'flex-separator') {
            return;
        }
        if (!getWidget(current.type)?.supportsRawValue()) {
            return;
        }
        const newWidgets = [...widgets];
        newWidgets[this.selectedIndex] = { ...current, rawValue: !current.rawValue };
        this.onUpdate(newWidgets);
    }

    private cycleMerge(): void {
        const widgets = this.widgets;
        const current = widgets[this.selectedIndex];
        if (!current || this.selectedIndex >= widgets.length - 1) {
            return;
        }
        if (current.type === 'separator' || current.type === 'flex-separator') {
            return;
        }
        let next: boolean | 'no-padding' | undefined;
        if (current.merge === undefined) {
            next = true;
        } else if (current.merge === true) {
            next = 'no-padding';
        } else {
            next = undefined;
        }
        const newWidgets = [...widgets];
        if (next === undefined) {
            const { merge, ...rest } = current;
            void merge;
            newWidgets[this.selectedIndex] = rest;
        } else {
            newWidgets[this.selectedIndex] = { ...current, merge: next };
        }
        this.onUpdate(newWidgets);
    }

    private toggleExcludeAlign(): void {
        if (!this.canExcludeAlign()) {
            return;
        }
        const widgets = this.widgets;
        const current = widgets[this.selectedIndex];
        if (!current || current.type === 'separator' || current.type === 'flex-separator') {
            return;
        }
        const newWidgets = [...widgets];
        if (current.excludeFromAutoAlign) {
            const { excludeFromAutoAlign, ...rest } = current;
            void excludeFromAutoAlign;
            newWidgets[this.selectedIndex] = rest;
        } else {
            newWidgets[this.selectedIndex] = { ...current, excludeFromAutoAlign: true };
        }
        this.onUpdate(newWidgets);
    }

    private handleCustomKeybind(data: string): void {
        const widgets = this.widgets;
        const current = widgets[this.selectedIndex];
        if (!current || current.type === 'separator' || current.type === 'flex-separator') {
            return;
        }
        const impl = getWidget(current.type);
        if (!impl?.getCustomKeybinds) {
            return;
        }
        const matched = impl.getCustomKeybinds(current).find((keybind) => keybind.key === data);
        if (!matched || !impl.handleEditorAction) {
            return;
        }
        // Only inline actions resolve; actions that would open a modal editor
        // (renderEditor) are cut in this port and no-op.
        const updated = impl.handleEditorAction(matched.action, current);
        if (updated) {
            const newWidgets = [...widgets];
            newWidgets[this.selectedIndex] = updated;
            this.onUpdate(newWidgets);
        }
    }

    // --- rendering ---------------------------------------------------------

    render(width: number): string[] {
        const theme = this.host.theme;
        const widgets = this.widgets;
        if (this.selectedIndex >= widgets.length) {
            this.selectedIndex = Math.max(0, widgets.length - 1);
        }

        const lines: string[] = [this.renderHeader(theme)];

        if (this.clearConfirm) {
            lines.push(
                '',
                theme.fg('warning', theme.bold('⚠ Confirm Clear Line')),
                `This will remove all widgets from Line ${this.lineNumber}.`,
                theme.fg('error', 'This action cannot be undone!'),
                '',
                theme.bold('Continue?'),
                ''
            );
            lines.push(...this.clearConfirm.render(width));
            return lines;
        }

        if (this.picker) {
            lines.push(...this.picker.render(width));
            return lines;
        }

        if (this.moveMode) {
            lines.push(theme.fg('dim', '↑↓ to move widget, ESC or Enter to exit move mode'));
        } else {
            lines.push(theme.fg('dim', this.helpText()));
            const customText = this.customKeybindsText();
            if (customText) {
                lines.push(theme.fg('dim', customText));
            }
        }

        if (widgets.some((widget) => widget.type === 'flex-separator') && !canDetectTerminalWidth()) {
            lines.push(
                '',
                theme.fg('warning', '⚠ Note: Terminal width detection is currently unavailable in your environment.'),
                theme.fg('dim', '  Flex separators will act as normal separators until width detection is available.')
            );
        }

        lines.push('');
        if (widgets.length === 0) {
            lines.push(theme.fg('dim', "No widgets. Press 'a' to add one."));
            return lines;
        }

        widgets.forEach((widget, index) => {
            lines.push(this.renderWidgetRow(theme, widget, index));
        });

        const current = widgets[this.selectedIndex];
        if (current) {
            lines.push('', theme.fg('muted', `  ${this.widgetDescription(current)}`));
        }
        return lines;
    }

    private renderHeader(theme: Theme): string {
        const settings = this.host.getSettings();
        let header = theme.bold(`Edit Line ${this.lineNumber}`);
        if (this.moveMode) {
            header += `  ${theme.fg('accent', '[MOVE MODE]')}`;
        }
        if (this.picker) {
            header += `  ${theme.fg('accent', `[${this.picker.actionLabel.toUpperCase()}]`)}`;
        }
        if (settings.powerline.enabled || Boolean(settings.defaultSeparator)) {
            const warning = settings.powerline.enabled
                ? 'Powerline mode active: manual separators disabled'
                : 'Default separator active: manual separators disabled';
            header += `  ${theme.fg('warning', `⚠ ${warning}`)}`;
        }
        return header;
    }

    private renderWidgetRow(theme: Theme, widget: WidgetItem, index: number): string {
        const settings = this.host.getSettings();
        const isSelected = index === this.selectedIndex;
        const marker = isSelected ? (this.moveMode ? '◆ ' : '▶ ') : '  ';
        const { displayText, modifierText } = this.editorDisplay(widget);
        let text = `${marker}${index + 1}. ${displayText}`;
        if (modifierText) {
            text += ` ${modifierText}`;
        }
        const impl = widget.type !== 'separator' && widget.type !== 'flex-separator'
            ? getWidget(widget.type)
            : null;
        if (impl?.supportsRawValue() && widget.rawValue) {
            text += ' (raw value)';
        }
        if (widget.merge === true) {
            text += ' (merged→)';
        }
        if (widget.merge === 'no-padding') {
            text += ' (merged-no-pad→)';
        }
        if (widget.excludeFromAutoAlign
            && settings.powerline.enabled
            && settings.powerline.autoAlign
            && !this.isMergedIntoPrevious(index)) {
            text += ' (no-align)';
        }
        return isSelected ? theme.fg('accent', text) : text;
    }

    private editorDisplay(widget: WidgetItem): WidgetEditorDisplay {
        if (widget.type === 'separator') {
            const char = widget.character ?? '|';
            return { displayText: `Separator ${char === ' ' ? '(space)' : char}` };
        }
        if (widget.type === 'flex-separator') {
            return { displayText: 'Flex Separator' };
        }
        const impl = getWidget(widget.type);
        return impl ? impl.getEditorDisplay(widget) : { displayText: `Unknown: ${widget.type}` };
    }

    private widgetDescription(widget: WidgetItem): string {
        if (widget.type === 'separator') {
            return 'A separator character between status line widgets';
        }
        if (widget.type === 'flex-separator') {
            return 'Expands to fill available terminal width';
        }
        return getWidget(widget.type)?.getDescription() ?? 'Unknown widget type';
    }

    private helpText(): string {
        const widgets = this.widgets;
        const hasWidgets = widgets.length > 0;
        const current = widgets[this.selectedIndex];
        const isSeparator = current?.type === 'separator';
        const isFlexSeparator = current?.type === 'flex-separator';

        let help = hasWidgets ? '↑↓ select, ←→ open type picker' : '(a)dd via picker, (i)nsert via picker';
        if (isSeparator) {
            help += ', Space edit separator';
        }
        if (hasWidgets) {
            help += ', Enter to move, (a)dd via picker, (i)nsert via picker, (k) clone, (d)elete, (c)lear line';
        }
        if (current && !isSeparator && !isFlexSeparator && getWidget(current.type)?.supportsRawValue()) {
            help += ', (r)aw value';
        }
        if (current && this.selectedIndex < widgets.length - 1 && !isSeparator && !isFlexSeparator) {
            help += ', (m)erge';
        }
        if (this.canExcludeAlign()) {
            help += ', e(x)clude align';
        }
        help += ', ESC back';
        return help;
    }

    private customKeybindsText(): string {
        const current = this.widgets[this.selectedIndex];
        if (!current || current.type === 'separator' || current.type === 'flex-separator') {
            return '';
        }
        const impl = getWidget(current.type);
        if (!impl?.getCustomKeybinds) {
            return '';
        }
        return impl.getCustomKeybinds(current).map((keybind) => keybind.label).join(', ');
    }

    invalidate(): void {
        this.clearConfirm?.invalidate();
    }
}
