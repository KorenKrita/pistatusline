import { platform } from 'node:os';

import type { Theme } from '@earendil-works/pi-coding-agent';
import { Key, matchesKey } from '@earendil-works/pi-tui';

import type { PowerlineConfig } from '../../types/PowerlineConfig';
import type { Settings } from '../../types/Settings';
import { checkPowerlineFonts, type PowerlineFontStatus } from '../../utils/powerline';
import { buildEnabledPowerlineSettings } from '../../utils/powerline-settings';
import { Confirm } from '../components/Confirm';
import { List, type ListItemInput } from '../components/List';
import type { ConfigHost, ConfigView } from '../types';
import {
    getCapSummary,
    getSeparatorSummary,
    getThemeSummary,
    type GlyphMode
} from './powerline/glyphs';
import { PowerlineSeparatorEditor } from './powerline/PowerlineSeparatorEditor';
import { PowerlineThemeSelector } from './powerline/PowerlineThemeSelector';

/** The four sub-editors reachable from the setup menu. */
type PowerlineMenuValue = GlyphMode | 'themes';

const MENU_LABEL_WIDTH = 11;

function menuLabel(label: string): string {
    return label.padEnd(MENU_LABEL_WIDTH, ' ');
}

function buildMenuItems(powerline: PowerlineConfig): ListItemInput<PowerlineMenuValue>[] {
    const disabled = !powerline.enabled;
    return [
        {
            label: menuLabel('Separator'),
            sublabel: `(${getSeparatorSummary(powerline)})`,
            value: 'separator',
            disabled,
            description: 'Choose the glyph used between powerline segments.'
        },
        {
            label: menuLabel('Start Cap'),
            sublabel: `(${getCapSummary(powerline, 'start')})`,
            value: 'startCap',
            disabled,
            description: 'Configure the cap glyph that appears at the start of each powerline line.'
        },
        {
            label: menuLabel('End Cap'),
            sublabel: `(${getCapSummary(powerline, 'end')})`,
            value: 'endCap',
            disabled,
            description: 'Configure the cap glyph that appears at the end of each powerline line.'
        },
        {
            label: menuLabel('Themes'),
            sublabel: `(${getThemeSummary(powerline)})`,
            value: 'themes',
            disabled,
            description: 'Preview built-in powerline themes or copy a theme into custom widget colors.'
        }
    ];
}

/** Signature capturing everything the menu items depend on, to skip rebuilds. */
function menuSignature(powerline: PowerlineConfig): string {
    return [
        powerline.enabled,
        getSeparatorSummary(powerline),
        getCapSummary(powerline, 'start'),
        getCapSummary(powerline, 'end'),
        getThemeSummary(powerline)
    ].join('|');
}

/**
 * Powerline configuration screen, ported from ccstatusline's `PowerlineSetup`.
 * The root {@link ConfigView} registered as `'powerline'`; it owns the font
 * status, the mode / align / continue toggles, and a menu into four sub-editors
 * ({@link PowerlineSeparatorEditor} ×3 + {@link PowerlineThemeSelector}), which
 * it holds as internal sub-components rather than routable views (mirroring how
 * {@link ItemsEditorView} hosts its `WidgetPicker`).
 *
 * Deviation from upstream: font installation is **not** executed. Upstream runs
 * `git clone` + `install.sh` via `execSync`, which would freeze the pi UI for
 * tens of seconds and modify the user's font directories. Instead, `(i)` opens
 * a read-only manual-install guide; the font status stays a passive check.
 */
export class PowerlineSetupView implements ConfigView {
    private readonly fontStatus: PowerlineFontStatus;
    private readonly menu: List<PowerlineMenuValue>;
    private signature: string;

    private editor: PowerlineSeparatorEditor | null = null;
    private themeSelector: PowerlineThemeSelector | null = null;
    private enableConfirm: Confirm | null = null;
    private showFontGuide = false;

    constructor(private readonly host: ConfigHost) {
        this.fontStatus = checkPowerlineFonts();
        const powerline = host.getSettings().powerline;
        this.signature = menuSignature(powerline);
        this.menu = new List<PowerlineMenuValue>(host.theme, buildMenuItems(powerline), {
            initialSelection: host.getMenuSelection('powerline'),
            showBackButton: true,
            wrapNavigation: true
        });
        this.menu.onSelectionChange = (_value, index) => host.setMenuSelection('powerline', index);
        this.menu.onSelect = (value) => this.onMenuSelect(value);
    }

    // --- input -------------------------------------------------------------

    handleInput(data: string): void {
        if (this.showFontGuide) {
            // Read-only guide: any key returns to the menu.
            this.showFontGuide = false;
            this.host.requestRender();
            return;
        }
        if (this.enableConfirm) {
            this.enableConfirm.handleInput(data);
            return;
        }
        if (this.editor) {
            this.editor.handleInput(data);
            this.host.requestRender();
            return;
        }
        if (this.themeSelector) {
            this.themeSelector.handleInput(data);
            this.host.requestRender();
            return;
        }
        this.handleMenuInput(data);
    }

    private handleMenuInput(data: string): void {
        if (matchesKey(data, Key.escape)) {
            this.host.navigate('main');
            return;
        }
        const settings = this.host.getSettings();
        const powerline = settings.powerline;

        if (data === 't' || data === 'T') {
            this.toggleEnabled();
            return;
        }
        if (data === 'i' || data === 'I') {
            this.showFontGuide = true;
            this.host.requestRender();
            return;
        }
        if ((data === 'a' || data === 'A') && powerline.enabled) {
            this.host.setSettings({ ...settings, powerline: { ...powerline, autoAlign: !powerline.autoAlign } });
            return;
        }
        if ((data === 'c' || data === 'C') && powerline.enabled) {
            this.host.setSettings({
                ...settings,
                powerline: { ...powerline, continueThemeAcrossLines: !powerline.continueThemeAcrossLines }
            });
            return;
        }
        this.menu.handleInput(data);
    }

    private toggleEnabled(): void {
        const settings = this.host.getSettings();
        const powerline = settings.powerline;
        if (powerline.enabled) {
            this.host.setSettings({ ...settings, powerline: { ...powerline, enabled: false } });
            return;
        }
        const hasManualSeparators = settings.lines.some((line) => line.some((item) => item.type === 'separator'));
        if (!hasManualSeparators) {
            this.host.setSettings(buildEnabledPowerlineSettings(settings, false));
            return;
        }
        this.enableConfirm = new Confirm(
            this.host.theme,
            () => {
                this.host.setSettings(buildEnabledPowerlineSettings(this.host.getSettings(), true));
                this.enableConfirm = null;
                this.host.requestRender();
            },
            () => {
                this.enableConfirm = null;
                this.host.requestRender();
            }
        );
        this.host.requestRender();
    }

    private onMenuSelect(value: PowerlineMenuValue | 'back'): void {
        if (value === 'back') {
            this.host.navigate('main');
            return;
        }
        if (value === 'themes') {
            this.themeSelector = new PowerlineThemeSelector(this.host, () => {
                this.themeSelector = null;
                this.host.requestRender();
            });
            this.host.requestRender();
            return;
        }
        this.editor = new PowerlineSeparatorEditor(this.host, value, () => {
            this.editor = null;
            this.host.requestRender();
        });
        this.host.requestRender();
    }

    private syncMenu(): void {
        const powerline = this.host.getSettings().powerline;
        const signature = menuSignature(powerline);
        if (signature !== this.signature) {
            this.signature = signature;
            const previous = this.menu.getSelectedIndex();
            this.menu.setItems(buildMenuItems(powerline), { showBackButton: true });
            this.menu.setSelectedIndex(previous);
        }
    }

    // --- rendering ---------------------------------------------------------

    render(width: number): string[] {
        if (this.showFontGuide) {
            return this.renderFontGuide();
        }
        if (this.editor) {
            return this.editor.render(width);
        }
        if (this.themeSelector) {
            return this.themeSelector.render(width);
        }

        const { theme } = this.host;
        const settings = this.host.getSettings();
        const lines: string[] = [this.renderTitle(theme, settings)];

        if (this.enableConfirm) {
            lines.push(...this.renderEnableConfirm(width));
            return lines;
        }

        this.syncMenu();
        lines.push(...this.renderStatus(theme, settings.powerline));
        lines.push('');
        lines.push(...this.menu.render(width));
        return lines;
    }

    private renderTitle(theme: Theme, settings: Settings): string {
        const hasFgOverride = Boolean(settings.overrideForegroundColor && settings.overrideForegroundColor !== 'none');
        let title = theme.bold('Powerline Setup');
        if (hasFgOverride) {
            title += '  ' + theme.fg('warning', '⚠ Global override for FG active');
        }
        return title;
    }

    private renderStatus(theme: Theme, powerline: PowerlineConfig): string[] {
        const lines: string[] = [];

        lines.push(this.fontStatus.installed
            ? '    Font Status: ' + theme.fg('success', '✓ Installed') + theme.fg('dim', ' - Ensure fonts are active in your terminal')
            : '    Font Status: ' + theme.fg('warning', '✗ Not Installed') + theme.fg('dim', ' - Press (i) to install Powerline fonts'));

        lines.push(' Powerline Mode: '
            + (powerline.enabled ? theme.fg('success', '✓ Enabled  ') : theme.fg('error', '✗ Disabled '))
            + theme.fg('dim', ' - Press (t) to toggle'));

        if (powerline.enabled) {
            lines.push('  Align Widgets: '
                + (powerline.autoAlign ? theme.fg('success', '✓ Enabled  ') : theme.fg('error', '✗ Disabled '))
                + theme.fg('dim', ' - Press (a) to toggle'));
            lines.push(' Continue Theme: '
                + (powerline.continueThemeAcrossLines ? theme.fg('success', '✓ Enabled  ') : theme.fg('error', '✗ Disabled '))
                + theme.fg('dim', ' - Press (c) to toggle'));
            lines.push('',
                theme.fg('dim', 'Powerline mode uses its own separator system'),
                theme.fg('dim', 'Continue Theme keeps the Powerline color sequence running across lines'));
        } else {
            lines.push('', theme.fg('dim', 'Enable Powerline mode to configure separators, caps, and themes.'));
        }
        return lines;
    }

    private renderEnableConfirm(width: number): string[] {
        const { theme } = this.host;
        return [
            '',
            theme.fg('warning', '⚠ Warning: Enabling Powerline mode will remove all existing manual separators from your status lines.'),
            theme.fg('dim', 'Powerline mode uses its own separator system and is incompatible with manual separators.'),
            '',
            'Do you want to continue?',
            '',
            ...(this.enableConfirm?.render(width) ?? [])
        ];
    }

    private renderFontGuide(): string[] {
        const { theme } = this.host;
        return [
            theme.fg('accent', theme.bold('Font Installation')),
            '',
            theme.bold('To install Powerline fonts manually:'),
            theme.fg('dim', '• Clone the fonts repository:'),
            '    ' + theme.fg('accent', 'https://github.com/powerline/fonts'),
            theme.fg('dim', '• Run its install.sh, which copies the .ttf/.otf files into'),
            theme.fg('dim', `  ${fontInstallTarget()} and refreshes the font cache.`),
            '',
            theme.fg('warning', theme.bold('Requirements: ')) + theme.fg('dim', 'Git, an internet connection, and write permissions.'),
            '',
            theme.fg('success', theme.bold('After install:')),
            theme.fg('dim', '• Restart your terminal.'),
            theme.fg('dim', '• Select a Powerline font (e.g. "Meslo LG S for Powerline").'),
            '',
            theme.fg('muted', 'Press any key to go back...')
        ];
    }

    invalidate(): void {
        this.menu.invalidate();
        this.enableConfirm?.invalidate();
        this.themeSelector?.invalidate();
    }
}

/** The platform's user font directory, shown in the manual-install guide. */
function fontInstallTarget(): string {
    switch (platform()) {
        case 'darwin':
            return '~/Library/Fonts';
        case 'win32':
            return 'AppData\\Local\\Microsoft\\Windows\\Fonts';
        default:
            return '~/.local/share/fonts';
    }
}
