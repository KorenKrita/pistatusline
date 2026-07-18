import { Key, matchesKey, wrapTextWithAnsi } from '@earendil-works/pi-tui';

import { getColorLevelString } from '../../types/ColorLevel';
import type { Settings } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import {
    applyColors,
    getAvailableBackgroundColorsForUI,
    getAvailableColorsForUI
} from '../../utils/colors';
import { GRADIENT_PRESET_NAMES } from '../../utils/gradient';
import { getWidget } from '../../utils/widgets';
import {
    clearAllWidgetStyling,
    cycleWidgetColor,
    cycleWidgetDim,
    resetWidgetStyling,
    setWidgetColor,
    toggleWidgetBold
} from '../color-menu/mutations';
import { Confirm } from '../components/Confirm';
import { isPrintable } from '../input-guards';
import type { ConfigHost, ConfigView } from '../types';

const BACK = 'back';
const VSCODE_WARNING
    = 'If colors appear incorrect in the VSCode integrated terminal, the '
    + '"Terminal › Integrated: Minimum Contrast Ratio" '
    + '(terminal.integrated.minimumContrastRatio) setting is forcing a minimum '
    + 'contrast between foreground and background colors. Set it to 1 to disable '
    + 'the contrast enforcement, or use a standalone terminal for accurate colors.';

/**
 * Per-widget colour editor for the selected status line, ported from
 * ccstatusline's `ColorMenu`. Cycles foreground/background colours (←→),
 * toggles background-edit mode (f), bold (b), dim (d), resets one widget (r),
 * clears the whole line (c), and toggles separator visibility (s). Direct
 * colour entry is available where the colour level supports it: hex (h,
 * truecolor), ANSI-256 (a, 256-colour) and per-character gradients (g,
 * foreground only, ≥256-colour).
 *
 * Widget rows are rendered with {@link applyColors} so each label shows in its
 * live colour; the `▶` marker (not a theme recolour) indicates the cursor,
 * mirroring upstream where the selection colour must not clobber the swatch.
 */
export class ColorMenuView implements ConfigView {
    private showSeparators = false;
    private editingBackground = false;
    /** The widget id (or {@link BACK}) currently under the cursor. */
    private highlightedId: string;
    private confirm: Confirm | null = null;

    /** `null` when inactive; otherwise the accumulated hex / ANSI-256 digits. */
    private hexInput: string | null = null;
    private ansi256Input: string | null = null;

    // Gradient sub-mode (foreground only).
    private gradientMode = false;
    private gradientIndex = 0;
    private gradientCustomStep: 'start' | 'end' | null = null;
    private gradientStartHex = '';
    private gradientHexInput = '';

    constructor(private readonly host: ConfigHost) {
        this.highlightedId = this.colorableWidgets()[0]?.id ?? BACK;
    }

    // --- derived state -----------------------------------------------------

    private get settings(): Settings {
        return this.host.getSettings();
    }

    private get lineIndex(): number {
        return this.host.getSelectedLine();
    }

    private get widgets(): WidgetItem[] {
        return this.settings.lines[this.lineIndex] ?? [];
    }

    private get level(): 'ansi16' | 'ansi256' | 'truecolor' {
        return getColorLevelString(this.settings.colorLevel);
    }

    /** Widgets whose colours can be edited: separators only while `showSeparators`. */
    private colorableWidgets(): WidgetItem[] {
        return this.widgets.filter((widget) => {
            if (widget.type === 'separator') {
                return this.showSeparators;
            }
            const impl = getWidget(widget.type);
            return impl ? impl.supportsColors(widget) : true;
        });
    }

    private selectedWidget(): WidgetItem | null {
        if (this.highlightedId === BACK) {
            return null;
        }
        return this.colorableWidgets().find((widget) => widget.id === this.highlightedId) ?? null;
    }

    /** Navigation order: each colourable widget id, then the Back row. */
    private navIds(): string[] {
        return [...this.colorableWidgets().map((widget) => widget.id), BACK];
    }

    private colorValues(): string[] {
        return getAvailableColorsForUI().map((color) => color.value || '');
    }

    private bgColorValues(): string[] {
        return getAvailableBackgroundColorsForUI().map((color) => color.value || '');
    }

    private defaultForeground(widget: WidgetItem): string {
        if (widget.type === 'separator' || widget.type === 'flex-separator') {
            return 'white';
        }
        const impl = getWidget(widget.type);
        return impl ? impl.getDefaultColor() : 'white';
    }

    private itemLabel(widget: WidgetItem): string {
        if (widget.type === 'separator') {
            const char = widget.character ?? '|';
            return `Separator: ${char === ' ' ? 'space' : char}`;
        }
        if (widget.type === 'flex-separator') {
            return 'Flex Separator';
        }
        const impl = getWidget(widget.type);
        return impl ? impl.getDisplayName() : `Unknown: ${widget.type}`;
    }

    private updateWidgets(next: WidgetItem[]): void {
        const settings = this.settings;
        const newLines = [...settings.lines];
        newLines[this.lineIndex] = next;
        this.host.setSettings({ ...settings, lines: newLines });
    }

    private goBack(): void {
        this.host.navigate('colorLines');
    }

    // --- input -------------------------------------------------------------

    handleInput(data: string): void {
        if (this.colorableWidgets().length === 0) {
            // No colourable widgets: any key returns to the line list.
            this.goBack();
            return;
        }
        if (this.confirm) {
            this.confirm.handleInput(data);
            return;
        }
        if (this.hexInput !== null) {
            this.handleHexInput(data);
            return;
        }
        if (this.ansi256Input !== null) {
            this.handleAnsi256Input(data);
            return;
        }
        if (this.gradientMode) {
            this.handleGradientInput(data);
            return;
        }
        this.handleNormalInput(data);
    }

    private handleNormalInput(data: string): void {
        if (matchesKey(data, Key.escape)) {
            if (this.editingBackground) {
                this.editingBackground = false;
                this.host.requestRender();
            } else {
                this.goBack();
            }
            return;
        }

        if (matchesKey(data, Key.up) || matchesKey(data, Key.down)) {
            const ids = this.navIds();
            const current = Math.max(0, ids.indexOf(this.highlightedId));
            const delta = matchesKey(data, Key.down) ? 1 : -1;
            this.highlightedId = ids[(current + delta + ids.length) % ids.length] ?? BACK;
            this.host.requestRender();
            return;
        }

        if (matchesKey(data, Key.enter)) {
            // Enter only acts on the Back row; colours cycle with ←→ instead.
            if (this.highlightedId === BACK) {
                this.goBack();
            }
            return;
        }

        if (matchesKey(data, Key.left) || matchesKey(data, Key.right)) {
            const widget = this.selectedWidget();
            if (widget) {
                this.updateWidgets(cycleWidgetColor({
                    widgets: this.widgets,
                    widgetId: widget.id,
                    direction: matchesKey(data, Key.right) ? 'right' : 'left',
                    editingBackground: this.editingBackground,
                    colors: this.colorValues(),
                    backgroundColors: this.bgColorValues()
                }));
            }
            return;
        }

        const key = data.toLowerCase();
        const widget = this.selectedWidget();
        const settings = this.settings;
        const colorLevel = settings.colorLevel ?? 0;

        if (key === 'f') {
            this.editingBackground = !this.editingBackground;
            this.host.requestRender();
        } else if (key === 'b') {
            if (widget) {
                this.updateWidgets(toggleWidgetBold(this.widgets, widget.id));
            }
        } else if (key === 'd') {
            if (widget) {
                this.updateWidgets(cycleWidgetDim(this.widgets, widget.id));
            }
        } else if (key === 'r') {
            if (widget) {
                this.updateWidgets(resetWidgetStyling(this.widgets, widget.id));
            }
        } else if (key === 'c') {
            this.startClearConfirm();
        } else if (key === 's') {
            if (!settings.powerline.enabled && !settings.defaultSeparator) {
                this.showSeparators = !this.showSeparators;
                const remaining = this.colorableWidgets();
                if (this.highlightedId !== BACK && !remaining.some((w) => w.id === this.highlightedId)) {
                    this.highlightedId = remaining[0]?.id ?? BACK;
                }
                this.host.requestRender();
            }
        } else if (key === 'h') {
            if (widget && colorLevel === 3) {
                this.hexInput = '';
                this.host.requestRender();
            }
        } else if (key === 'a') {
            if (widget && colorLevel === 2) {
                this.ansi256Input = '';
                this.host.requestRender();
            }
        } else if (key === 'g') {
            if (widget && !this.editingBackground && colorLevel >= 2) {
                this.gradientMode = true;
                this.gradientIndex = 0;
                this.gradientCustomStep = null;
                this.gradientStartHex = '';
                this.gradientHexInput = '';
                this.host.requestRender();
            }
        }
    }

    private handleHexInput(data: string): void {
        if (matchesKey(data, Key.up) || matchesKey(data, Key.down)) {
            return;
        }
        if (matchesKey(data, Key.escape)) {
            this.hexInput = null;
            this.host.requestRender();
            return;
        }
        if (matchesKey(data, Key.enter)) {
            const input = this.hexInput ?? '';
            if (input.length === 6) {
                const widget = this.selectedWidget();
                if (widget) {
                    this.updateWidgets(setWidgetColor(this.widgets, widget.id, `hex:${input}`, this.editingBackground));
                }
                this.hexInput = null;
            }
            this.host.requestRender();
            return;
        }
        if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
            this.hexInput = (this.hexInput ?? '').slice(0, -1);
            this.host.requestRender();
            return;
        }
        if (isPrintable(data) && (this.hexInput ?? '').length < 6) {
            const upper = data.toUpperCase();
            if (/^[0-9A-F]$/.test(upper)) {
                this.hexInput = (this.hexInput ?? '') + upper;
                this.host.requestRender();
            }
        }
    }

    private handleAnsi256Input(data: string): void {
        if (matchesKey(data, Key.up) || matchesKey(data, Key.down)) {
            return;
        }
        if (matchesKey(data, Key.escape)) {
            this.ansi256Input = null;
            this.host.requestRender();
            return;
        }
        if (matchesKey(data, Key.enter)) {
            const code = parseInt(this.ansi256Input ?? '', 10);
            if (!isNaN(code) && code >= 0 && code <= 255) {
                const widget = this.selectedWidget();
                if (widget) {
                    this.updateWidgets(setWidgetColor(this.widgets, widget.id, `ansi256:${code}`, this.editingBackground));
                    this.ansi256Input = null;
                }
            }
            this.host.requestRender();
            return;
        }
        if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
            this.ansi256Input = (this.ansi256Input ?? '').slice(0, -1);
            this.host.requestRender();
            return;
        }
        if (isPrintable(data) && (this.ansi256Input ?? '').length < 3 && /^[0-9]$/.test(data)) {
            const newInput = (this.ansi256Input ?? '') + data;
            if (parseInt(newInput, 10) <= 255) {
                this.ansi256Input = newInput;
                this.host.requestRender();
            }
        }
    }

    private handleGradientInput(data: string): void {
        const exitGradient = (): void => {
            this.gradientMode = false;
            this.gradientCustomStep = null;
            this.gradientStartHex = '';
            this.gradientHexInput = '';
        };
        const applyGradientValue = (value: string): void => {
            const widget = this.selectedWidget();
            if (widget) {
                this.updateWidgets(setWidgetColor(this.widgets, widget.id, value, false));
            }
            exitGradient();
            this.host.requestRender();
        };

        if (this.gradientCustomStep) {
            if (matchesKey(data, Key.escape)) {
                this.gradientCustomStep = null;
                this.gradientHexInput = '';
                this.host.requestRender();
            } else if (matchesKey(data, Key.enter)) {
                if (this.gradientHexInput.length === 6) {
                    if (this.gradientCustomStep === 'start') {
                        this.gradientStartHex = this.gradientHexInput;
                        this.gradientHexInput = '';
                        this.gradientCustomStep = 'end';
                        this.host.requestRender();
                    } else {
                        applyGradientValue(`gradient:${this.gradientStartHex}-${this.gradientHexInput}`);
                    }
                }
            } else if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
                this.gradientHexInput = this.gradientHexInput.slice(0, -1);
                this.host.requestRender();
            } else if (isPrintable(data) && this.gradientHexInput.length < 6) {
                const upper = data.toUpperCase();
                if (/^[0-9A-F]$/.test(upper)) {
                    this.gradientHexInput += upper;
                    this.host.requestRender();
                }
            }
            return;
        }

        const total = GRADIENT_PRESET_NAMES.length + 1;
        if (matchesKey(data, Key.escape)) {
            exitGradient();
            this.host.requestRender();
        } else if (matchesKey(data, Key.up)) {
            this.gradientIndex = (this.gradientIndex - 1 + total) % total;
            this.host.requestRender();
        } else if (matchesKey(data, Key.down)) {
            this.gradientIndex = (this.gradientIndex + 1) % total;
            this.host.requestRender();
        } else if (matchesKey(data, Key.enter)) {
            const preset = GRADIENT_PRESET_NAMES[this.gradientIndex];
            if (preset !== undefined) {
                applyGradientValue(`gradient:${preset}`);
            } else {
                this.gradientStartHex = '';
                this.gradientHexInput = '';
                this.gradientCustomStep = 'start';
                this.host.requestRender();
            }
        }
    }

    private startClearConfirm(): void {
        this.confirm = new Confirm(
            this.host.theme,
            () => {
                this.updateWidgets(clearAllWidgetStyling(this.widgets));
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

    // --- rendering ---------------------------------------------------------

    render(width: number): string[] {
        const colorable = this.colorableWidgets();
        if (colorable.length === 0) {
            return this.renderNoItems();
        }
        // Keep the cursor valid if the colourable set shrank (e.g. after (s)).
        if (this.highlightedId !== BACK && !colorable.some((w) => w.id === this.highlightedId)) {
            this.highlightedId = colorable[0]?.id ?? BACK;
        }
        if (this.confirm) {
            return this.renderClearConfirm(width);
        }
        if (this.gradientMode) {
            return this.renderGradient();
        }
        return this.renderMain(width, colorable);
    }

    private renderNoItems(): string[] {
        const { theme } = this.host;
        return [
            theme.bold(`Configure Colors - Line ${this.lineIndex + 1}`),
            '',
            theme.fg('dim', 'No colorable widgets in the status line.'),
            theme.fg('dim', 'Add a widget first to continue.'),
            '',
            theme.fg('muted', 'Press any key to go back...')
        ];
    }

    private renderMain(width: number, colorable: WidgetItem[]): string[] {
        const { theme } = this.host;
        const settings = this.settings;
        const level = this.level;
        const lines: string[] = [];

        let title = theme.bold(`Configure Colors - Line ${this.lineIndex + 1}`);
        if (this.editingBackground) {
            title += theme.fg('warning', ' [Background Mode]');
        }
        lines.push(title);

        const override = this.globalOverrideMessage();
        if (override) {
            lines.push(theme.fg('warning', override));
        }

        if (this.hexInput !== null) {
            lines.push(...this.renderHexPrompt());
        } else if (this.ansi256Input !== null) {
            lines.push(...this.renderAnsi256Prompt());
        } else {
            lines.push(theme.fg('dim', this.helpText()));
            if (!settings.powerline.enabled && !settings.defaultSeparator) {
                const state = this.showSeparators ? theme.fg('accent', 'ON') : theme.fg('dim', 'OFF');
                lines.push(theme.fg('dim', '(s)how separators: ') + state);
            }
            lines.push('');
            lines.push(this.renderCurrentColor());
        }

        lines.push('');

        colorable.forEach((widget, index) => {
            const label = `${index + 1}: ${this.itemLabel(widget)}`;
            const styled = applyColors(
                label,
                widget.color ?? this.defaultForeground(widget),
                widget.backgroundColor,
                widget.bold,
                level,
                widget.dim
            );
            const marker = widget.id === this.highlightedId ? '▶  ' : '   ';
            lines.push(marker + styled);
        });
        const backSelected = this.highlightedId === BACK;
        const backText = `${backSelected ? '▶  ' : '   '}← Back`;
        lines.push(backSelected ? theme.fg('accent', backText) : backText);

        lines.push('');
        lines.push(theme.fg('warning', '⚠ VSCode Users:'));
        for (const wrapped of wrapTextWithAnsi(VSCODE_WARNING, Math.max(1, width))) {
            lines.push(theme.fg('dim', wrapped));
        }

        return lines;
    }

    /** The current foreground/background swatch line, or a blank when Back is selected. */
    private renderCurrentColor(): string {
        const widget = this.selectedWidget();
        if (!widget) {
            return '';
        }
        const { theme } = this.host;
        const level = this.level;
        const colorList = this.editingBackground ? this.bgColorValues() : this.colorValues();
        const currentColor = this.editingBackground
            ? (widget.backgroundColor ?? '')
            : (widget.color ?? this.defaultForeground(widget));

        const colorIndex = colorList.indexOf(currentColor);
        const numText = colorIndex === -1 ? 'custom' : `${colorIndex + 1}/${colorList.length}`;

        let swatch: string;
        if (!currentColor) {
            swatch = theme.fg('dim', this.editingBackground ? '(no background)' : '(default)');
        } else if (this.editingBackground) {
            swatch = applyColors(` ${this.colorDisplayName(currentColor, true)} `, undefined, currentColor, false, level);
        } else {
            swatch = applyColors(this.colorDisplayName(currentColor, false), currentColor, undefined, false, level);
        }

        const indicators = [
            widget.bold ? '[BOLD]' : null,
            widget.dim === true ? '[DIM]' : null,
            widget.dim === 'parens' ? '[DIM ()]' : null
        ].filter((value): value is string => value !== null).join(' ');

        const direction = this.editingBackground ? 'background' : 'foreground';
        const suffix = indicators ? ` ${indicators}` : '';
        return `Current ${direction} (${numText}): ${swatch}${suffix}`;
    }

    private colorDisplayName(color: string, isBackground: boolean): string {
        if (color.startsWith('ansi256:')) {
            return `ANSI ${color.substring(8)}`;
        }
        if (color.startsWith('hex:')) {
            return `#${color.substring(4)}`;
        }
        if (!isBackground && color.startsWith('gradient:')) {
            const body = color.substring(9);
            return GRADIENT_PRESET_NAMES.includes(body.toLowerCase())
                ? `Gradient: ${body.toLowerCase()}`
                : `Gradient: ${body}`;
        }
        const options = isBackground ? getAvailableBackgroundColorsForUI() : getAvailableColorsForUI();
        return options.find((option) => option.value === color)?.name ?? color;
    }

    private helpText(): string {
        const colorLevel = this.settings.colorLevel ?? 0;
        const direction = this.editingBackground ? 'background' : 'foreground';
        const direct = colorLevel === 3 ? ' (h)ex,' : colorLevel === 2 ? ' (a)nsi256,' : '';
        const gradient = !this.editingBackground && colorLevel >= 2 ? ' (g)radient,' : '';
        return `↑↓ to select, ←→ to cycle ${direction}, (f) to toggle bg/fg, (b)old, (d)im,${direct}${gradient} (r)eset, (c)lear all, ESC to go back`;
    }

    private renderHexPrompt(): string[] {
        const { theme } = this.host;
        const input = this.hexInput ?? '';
        const pad = input.length < 6 ? '_'.repeat(6 - input.length) : '';
        return [
            'Enter 6-digit hex color code (without #):',
            `#${input}${theme.fg('dim', pad)}`,
            ' ',
            theme.fg('dim', 'Press Enter when done, ESC to cancel')
        ];
    }

    private renderAnsi256Prompt(): string[] {
        const { theme } = this.host;
        const input = this.ansi256Input ?? '';
        const pad = '_'.repeat(Math.max(0, 3 - input.length));
        return [
            'Enter ANSI 256 color code (0-255):',
            `${input}${theme.fg('dim', pad)}`,
            ' ',
            theme.fg('dim', 'Press Enter when done, ESC to cancel')
        ];
    }

    private renderGradient(): string[] {
        const { theme } = this.host;
        const level = this.level;
        const widget = this.selectedWidget();
        const widgetName = widget ? this.itemLabel(widget) : '';

        if (this.gradientCustomStep) {
            const pad = this.gradientHexInput.length < 6 ? '_'.repeat(6 - this.gradientHexInput.length) : '';
            const lines = [
                theme.bold(`Custom Gradient${widgetName ? ` - ${widgetName}` : ''}`),
                '',
                this.gradientCustomStep === 'start'
                    ? 'Enter START hex color (without #):'
                    : 'Enter END hex color (without #):'
            ];
            if (this.gradientCustomStep === 'end') {
                lines.push(theme.fg('dim', `Start: #${this.gradientStartHex}`));
            }
            lines.push(`#${this.gradientHexInput}${theme.fg('dim', pad)}`);
            lines.push(' ');
            lines.push(theme.fg('dim', 'Press Enter when done, ESC to go back'));
            return lines;
        }

        const lines = [
            theme.bold(`Select Gradient${widgetName ? ` - ${widgetName}` : ''}`),
            '',
            theme.fg('dim', '↑↓ to select, Enter to apply, ESC to cancel'),
            ''
        ];
        GRADIENT_PRESET_NAMES.forEach((name, index) => {
            const marker = index === this.gradientIndex ? '▶ ' : '  ';
            lines.push(marker + applyColors(name, `gradient:${name}`, undefined, index === this.gradientIndex, level));
        });
        const customMarker = this.gradientIndex === GRADIENT_PRESET_NAMES.length ? '▶ ' : '  ';
        lines.push(`${customMarker}Custom (enter two hex stops)`);
        return lines;
    }

    private renderClearConfirm(width: number): string[] {
        const { theme } = this.host;
        return [
            theme.fg('warning', '⚠ Confirm Clear All Colors'),
            '',
            'This will reset all colors for all widgets to their defaults.',
            theme.fg('error', 'This action cannot be undone!'),
            '',
            'Continue?',
            '',
            ...(this.confirm?.render(width) ?? [])
        ];
    }

    private globalOverrideMessage(): string | null {
        const settings = this.settings;
        const hasFg = Boolean(settings.overrideForegroundColor);
        const hasBg = Boolean(settings.overrideBackgroundColor) && !settings.powerline.enabled;
        if (hasFg && hasBg) {
            return '⚠ Global override for FG and BG active';
        }
        if (hasFg) {
            return '⚠ Global override for FG active';
        }
        if (hasBg) {
            return '⚠ Global override for BG active';
        }
        return null;
    }

    invalidate(): void {
        this.confirm?.invalidate();
    }
}
