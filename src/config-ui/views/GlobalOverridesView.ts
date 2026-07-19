import { Key, matchesKey, wrapTextWithAnsi } from '@earendil-works/pi-tui';

import { getColorLevelString } from '../../types/ColorLevel';
import type { Settings } from '../../types/Settings';
import {
    applyColors,
    getAvailableBackgroundColorsForUI,
    getAvailableColorsForUI,
    getColorDisplayName
} from '../../utils/colors';
import { GRADIENT_PRESET_NAMES } from '../../utils/gradient';
import { Confirm } from '../components/Confirm';
import { isPrintable } from '../input-guards';
import type { ConfigHost, ConfigView } from '../types';

/** Right-alignment width shared by every option label (longest is 17 chars). */
const LABEL_WIDTH = 17;

const SUBTITLE = 'Configure automatic padding and separators between widgets';
const POWERLINE_WARNING = '⚠ Some options are disabled while Powerline mode is active';
const POWERLINE_DISABLED = '[disabled - Powerline active]';

/** Footer explanation block, ported verbatim (all wording is pi-truthful). */
const NOTES = [
    "Note: These settings are applied during rendering and don't add widgets to your widget list.",
    '• Inherit colors: Separators will use colors from the preceding widget',
    '• Global Bold: Makes all text bold regardless of individual settings',
    '• Minimalist Mode: Strips decorative prefixes and labels from widgets',
    '• Override colors: All widgets will use these colors instead of their configured colors'
];

/**
 * Global Overrides screen, ported from ccstatusline's `GlobalOverridesMenu`.
 * Unlike the cursor-driven list menus, upstream drives this screen entirely
 * with per-row hotkeys, so the port keeps that model: rows are hand-drawn (the
 * colour swatches must render in their own colour, which a {@link List}
 * selection highlight would clobber) and single letters mutate the working
 * settings in place — (o) global bold, (m) minimalist mode, (p) default
 * padding, (f/g/x) override foreground, (b/c) override background, (i) inherit
 * separator colours, (s) default separator.
 *
 * Powerline mode disables the background, inherit-colours and separator options
 * (they conflict with per-widget powerline backgrounds), matching upstream.
 * Setting a non-empty default separator while manual separators exist prompts a
 * confirmation before stripping them. The foreground gradient picker mirrors the
 * shared inline flow used by {@link ColorMenuView}.
 */
export class GlobalOverridesView implements ConfigView {
    private editingPadding = false;
    private editingSeparator = false;
    private paddingInput = '';
    private separatorInput = '';
    private confirm: Confirm | null = null;

    // Gradient sub-mode (override foreground only).
    private gradientMode = false;
    private gradientIndex = 0;
    private gradientCustomStep: 'start' | 'end' | null = null;
    private gradientStartHex = '';
    private gradientHexInput = '';

    constructor(private readonly host: ConfigHost) {}

    // --- derived state -----------------------------------------------------

    private get settings(): Settings {
        return this.host.getSettings();
    }

    private get isPowerlineEnabled(): boolean {
        return this.settings.powerline.enabled;
    }

    private get level(): 'ansi16' | 'ansi256' | 'truecolor' {
        return getColorLevelString(this.settings.colorLevel);
    }

    private hasManualSeparators(): boolean {
        return this.settings.lines.some((line) => line.some((item) => item.type === 'separator'));
    }

    // --- input -------------------------------------------------------------

    handleInput(data: string): void {
        if (this.confirm) {
            this.confirm.handleInput(data);
            return;
        }
        if (this.editingPadding) {
            this.handlePaddingInput(data);
            return;
        }
        if (this.editingSeparator) {
            this.handleSeparatorInput(data);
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
            this.host.navigate('main');
            return;
        }
        const settings = this.settings;
        switch (data.toLowerCase()) {
            case 'o':
                this.host.setSettings({ ...settings, globalBold: !settings.globalBold });
                break;
            case 'm':
                this.host.setSettings({ ...settings, minimalistMode: !settings.minimalistMode });
                break;
            case 'p':
                this.paddingInput = settings.defaultPadding ?? '';
                this.editingPadding = true;
                this.host.requestRender();
                break;
            case 'f':
                this.cycleForeground();
                break;
            case 'g':
                this.enterGradient();
                break;
            case 'x':
                this.host.setSettings({ ...settings, overrideForegroundColor: undefined });
                break;
            case 'b':
                if (!this.isPowerlineEnabled) {
                    this.cycleBackground();
                }
                break;
            case 'c':
                if (!this.isPowerlineEnabled) {
                    this.host.setSettings({ ...settings, overrideBackgroundColor: undefined });
                }
                break;
            case 'i':
                if (!this.isPowerlineEnabled) {
                    this.host.setSettings({
                        ...settings,
                        inheritSeparatorColors: !settings.inheritSeparatorColors
                    });
                }
                break;
            case 's':
                if (!this.isPowerlineEnabled) {
                    this.separatorInput = settings.defaultSeparator ?? '';
                    this.editingSeparator = true;
                    this.host.requestRender();
                }
                break;
        }
    }

    /** Advance the override foreground through the palette, wrapping to "none". */
    private cycleForeground(): void {
        const settings = this.settings;
        const values = getAvailableColorsForUI().map((color) => color.value);
        const index = values.indexOf(settings.overrideForegroundColor ?? '');
        const next = values[(index + 1) % values.length] ?? '';
        this.host.setSettings({
            ...settings,
            overrideForegroundColor: next === '' ? undefined : next
        });
    }

    /** Advance the override background through the palette, wrapping to "none". */
    private cycleBackground(): void {
        const settings = this.settings;
        const values = getAvailableBackgroundColorsForUI().map((color) => color.value);
        const index = values.indexOf(settings.overrideBackgroundColor ?? '');
        const next = values[(index + 1) % values.length] ?? '';
        this.host.setSettings({
            ...settings,
            overrideBackgroundColor: next === '' ? undefined : next
        });
    }

    private enterGradient(): void {
        this.gradientMode = true;
        this.gradientIndex = 0;
        this.gradientCustomStep = null;
        this.gradientStartHex = '';
        this.gradientHexInput = '';
        this.host.requestRender();
    }

    private handlePaddingInput(data: string): void {
        if (matchesKey(data, Key.enter)) {
            this.host.setSettings({ ...this.settings, defaultPadding: this.paddingInput });
            this.editingPadding = false;
            return;
        }
        if (matchesKey(data, Key.escape)) {
            this.paddingInput = this.settings.defaultPadding ?? '';
            this.editingPadding = false;
            this.host.requestRender();
            return;
        }
        if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
            this.paddingInput = this.paddingInput.slice(0, -1);
            this.host.requestRender();
            return;
        }
        if (isPrintable(data)) {
            this.paddingInput += data;
            this.host.requestRender();
        }
    }

    private handleSeparatorInput(data: string): void {
        if (matchesKey(data, Key.enter)) {
            this.commitSeparator();
            return;
        }
        if (matchesKey(data, Key.escape)) {
            this.separatorInput = this.settings.defaultSeparator ?? '';
            this.editingSeparator = false;
            this.host.requestRender();
            return;
        }
        if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) {
            this.separatorInput = this.separatorInput.slice(0, -1);
            this.host.requestRender();
            return;
        }
        if (isPrintable(data)) {
            this.separatorInput += data;
            this.host.requestRender();
        }
    }

    /**
     * Apply the edited default separator. A non-empty value while manual
     * separators exist prompts a confirmation first (it will strip them);
     * otherwise it applies directly, clearing to `undefined` when empty.
     */
    private commitSeparator(): void {
        const settings = this.settings;
        if (this.separatorInput && this.hasManualSeparators()) {
            this.editingSeparator = false;
            this.startSeparatorConfirm();
            return;
        }
        const lines = this.separatorInput
            ? settings.lines.map((line) => line.filter((item) => item.type !== 'separator'))
            : settings.lines;
        this.host.setSettings({
            ...settings,
            defaultSeparator: this.separatorInput || undefined,
            lines
        });
        this.editingSeparator = false;
    }

    private startSeparatorConfirm(): void {
        this.confirm = new Confirm(
            this.host.theme,
            () => {
                const settings = this.host.getSettings();
                this.host.setSettings({
                    ...settings,
                    defaultSeparator: this.separatorInput,
                    lines: settings.lines.map((line) => line.filter((item) => item.type !== 'separator'))
                });
                this.confirm = null;
                this.host.requestRender();
            },
            () => {
                this.separatorInput = this.host.getSettings().defaultSeparator ?? '';
                this.confirm = null;
                this.host.requestRender();
            }
        );
        this.host.requestRender();
    }

    private handleGradientInput(data: string): void {
        const exitGradient = (): void => {
            this.gradientMode = false;
            this.gradientCustomStep = null;
            this.gradientStartHex = '';
            this.gradientHexInput = '';
        };
        const applyGradientValue = (value: string): void => {
            this.host.setSettings({ ...this.settings, overrideForegroundColor: value });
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

    // --- rendering ---------------------------------------------------------

    render(width: number): string[] {
        if (this.gradientMode) {
            return this.renderGradient();
        }

        const { theme } = this.host;
        const lines: string[] = [
            theme.bold('Global Overrides'),
            theme.fg('dim', SUBTITLE)
        ];
        if (this.isPowerlineEnabled) {
            lines.push(theme.fg('warning', POWERLINE_WARNING));
        }
        lines.push('');

        if (this.editingPadding) {
            lines.push(...this.renderPaddingPrompt());
        } else if (this.editingSeparator) {
            lines.push(...this.renderSeparatorPrompt());
        } else if (this.confirm) {
            lines.push(...this.renderSeparatorConfirm(width));
        } else {
            lines.push(...this.renderRows(width));
        }
        return lines;
    }

    private renderRows(width: number): string[] {
        const { theme } = this.host;
        const settings = this.settings;
        const dim = (text: string): string => theme.fg('dim', text);
        const lines: string[] = [];

        lines.push(this.row('Global Bold', this.toggle(settings.globalBold) + dim(' - Press (o) to toggle')));
        lines.push(this.row('Minimalist Mode', this.toggle(settings.minimalistMode) + dim(' - Press (m) to toggle')));
        lines.push(this.row('Default Padding', this.textValue(settings.defaultPadding) + dim(' - Press (p) to edit')));
        lines.push(this.row('Override FG Color', this.foregroundSwatch() + dim(' - (f) cycle, (g) gradient, (x) clear')));

        if (this.isPowerlineEnabled) {
            lines.push(this.row('Override BG Color', dim(POWERLINE_DISABLED)));
            lines.push(this.row('Inherit Colors', dim(POWERLINE_DISABLED)));
            lines.push(this.row('Default Separator', dim(POWERLINE_DISABLED)));
        } else {
            lines.push(this.row('Override BG Color', this.backgroundSwatch() + dim(' - (b) cycle, (c) clear')));
            lines.push(this.row('Inherit Colors', this.toggle(settings.inheritSeparatorColors) + dim(' - Press (i) to toggle')));
            lines.push(this.row('Default Separator', this.textValue(settings.defaultSeparator) + dim(' - Press (s) to edit')));
        }

        lines.push('');
        lines.push(dim('Press ESC to go back'));
        lines.push('');
        for (const note of NOTES) {
            for (const wrapped of wrapTextWithAnsi(note, Math.max(1, width))) {
                lines.push(dim(wrapped));
            }
        }
        return lines;
    }

    private row(label: string, body: string): string {
        return `${label.padStart(LABEL_WIDTH)}: ${body}`;
    }

    private toggle(on: boolean): string {
        const { theme } = this.host;
        return on ? theme.fg('success', '✓ Enabled') : theme.fg('error', '✗ Disabled');
    }

    private textValue(value: string | undefined): string {
        const { theme } = this.host;
        return value ? theme.fg('accent', `"${value}"`) : theme.fg('dim', '(none)');
    }

    private foregroundSwatch(): string {
        const value = this.settings.overrideForegroundColor;
        if (!value) {
            return this.host.theme.fg('dim', '(none)');
        }
        return applyColors(this.colorDisplayName(value, false), value, undefined, false, this.level);
    }

    private backgroundSwatch(): string {
        const value = this.settings.overrideBackgroundColor;
        if (!value) {
            return this.host.theme.fg('dim', '(none)');
        }
        return applyColors(` ${this.colorDisplayName(value, true)} `, undefined, value, false, this.level);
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
        return getColorDisplayName(color);
    }

    private renderPaddingPrompt(): string[] {
        const { theme } = this.host;
        const value = this.paddingInput
            ? theme.fg('accent', `"${this.paddingInput}"`)
            : theme.fg('dim', '(empty)');
        return [
            `Enter default padding (applied to left and right of each widget): ${value}`,
            theme.fg('dim', 'Press Enter to save, ESC to cancel')
        ];
    }

    private renderSeparatorPrompt(): string[] {
        const { theme } = this.host;
        const value = this.separatorInput
            ? theme.fg('accent', `"${this.separatorInput}"`)
            : theme.fg('dim', '(empty - no separator will be added)');
        return [
            `Enter default separator (placed between widgets): ${value}`,
            theme.fg('dim', 'Press Enter to save, ESC to cancel')
        ];
    }

    private renderSeparatorConfirm(width: number): string[] {
        const { theme } = this.host;
        const value = this.separatorInput ? `"${this.separatorInput}"` : '(empty)';
        return [
            theme.fg(
                'warning',
                '⚠ Warning: Setting a default separator will remove all existing manual separators from your status lines.'
            ),
            '',
            `New default separator: ${theme.fg('accent', value)}`,
            '',
            'Do you want to continue?',
            '',
            ...(this.confirm?.render(width) ?? [])
        ];
    }

    private renderGradient(): string[] {
        const { theme } = this.host;
        const level = this.level;

        if (this.gradientCustomStep) {
            const pad = this.gradientHexInput.length < 6 ? '_'.repeat(6 - this.gradientHexInput.length) : '';
            const lines = [
                theme.bold('Custom Gradient - Override FG Color'),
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
            theme.bold('Select Gradient - Override FG Color'),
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

    invalidate(): void {
        this.confirm?.invalidate();
    }
}
