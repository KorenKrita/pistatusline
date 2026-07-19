import { Key, matchesKey } from '@earendil-works/pi-tui';

import type { Settings } from '../../../types/Settings';
import { getPowerlineTheme, getPowerlineThemes } from '../../../utils/colors';
import { applyCustomPowerlineTheme } from '../../../utils/powerline-settings';
import { Confirm } from '../../components/Confirm';
import { List, type ListItemInput } from '../../components/List';
import type { ConfigHost } from '../../types';

/** Build the theme list entries, tagging the theme that was active on entry as `(original)`. */
function buildThemeItems(themes: string[], originalTheme: string): ListItemInput<string>[] {
    return themes.map((themeName) => {
        const theme = getPowerlineTheme(themeName);
        return {
            label: theme?.name ?? themeName,
            ...(themeName === originalTheme ? { sublabel: '(original)' } : {}),
            value: themeName,
            description: theme?.description ?? ''
        };
    });
}

/**
 * Built-in Powerline theme picker, ported from ccstatusline's
 * `PowerlineThemeSelector`. An internal sub-component of
 * {@link PowerlineSetupView}. Highlighting a theme live-previews it by writing
 * `powerline.theme` into the working settings; `Enter` keeps the preview and
 * closes, `ESC` restores the settings captured on entry, and `(c)` copies the
 * selected theme's palette onto every widget (switching to `custom` mode) after
 * a confirmation. Only reachable while Powerline mode is enabled.
 */
export class PowerlineThemeSelector {
    private readonly list: List<string>;
    private readonly themes: string[];
    private readonly originalSettings: Settings;
    private readonly originalTheme: string;
    private confirm: Confirm | null = null;

    constructor(
        private readonly host: ConfigHost,
        private readonly onBack: () => void
    ) {
        this.originalSettings = structuredClone(host.getSettings());
        this.originalTheme = this.originalSettings.powerline.theme ?? 'custom';
        this.themes = getPowerlineThemes();
        const currentTheme = host.getSettings().powerline.theme ?? 'custom';
        const initial = Math.max(0, this.themes.indexOf(currentTheme));
        this.list = new List<string>(host.theme, buildThemeItems(this.themes, this.originalTheme), {
            initialSelection: initial,
            wrapNavigation: true
        });
        this.list.onSelectionChange = (value) => this.previewTheme(value);
        this.list.onSelect = () => this.onBack();
    }

    /** The theme name under the cursor (never `'back'`; the list has no back button). */
    private get selectedThemeName(): string {
        return this.themes[this.list.getSelectedIndex()] ?? 'custom';
    }

    // --- input -------------------------------------------------------------

    handleInput(data: string): void {
        if (this.confirm) {
            this.confirm.handleInput(data);
            return;
        }
        if (matchesKey(data, Key.escape)) {
            // Cancel: restore the settings captured when the selector opened.
            this.host.setSettings(structuredClone(this.originalSettings));
            this.onBack();
            return;
        }
        if (data === 'c' || data === 'C') {
            if (this.selectedThemeName !== 'custom') {
                this.openCustomizeConfirm();
            }
            return;
        }
        this.list.handleInput(data);
    }

    /** Live-preview the highlighted theme by writing it into the working settings. */
    private previewTheme(value: string): void {
        if (value === 'back') {
            return;
        }
        const settings = this.host.getSettings();
        this.host.setSettings({ ...settings, powerline: { ...settings.powerline, theme: value } });
    }

    private openCustomizeConfirm(): void {
        this.confirm = new Confirm(
            this.host.theme,
            () => {
                const updated = applyCustomPowerlineTheme(this.host.getSettings(), this.selectedThemeName);
                if (updated) {
                    this.host.setSettings(updated);
                }
                this.confirm = null;
                this.onBack();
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
        const { theme } = this.host;
        if (this.confirm) {
            return [
                theme.fg('warning', theme.bold('⚠ Confirm Customization')),
                '',
                'This will copy the current theme colors to your widgets',
                'and switch to Custom theme mode.',
                theme.fg('error', 'This will overwrite any existing custom colors!'),
                '',
                'Continue?',
                '',
                ...(this.confirm?.render(width) ?? [])
            ];
        }

        const showCustomize = this.selectedThemeName !== 'custom';
        const lines: string[] = [];
        lines.push(theme.bold('Powerline Theme Selection  |  ') + theme.fg('dim', `Original: ${this.originalTheme}`));
        lines.push(theme.fg('dim', `↑↓ navigate, Enter apply${showCustomize ? ', (c)ustomize theme' : ''}, ESC cancel`));
        lines.push('');
        lines.push(...this.list.render(width));
        if (showCustomize) {
            lines.push('', theme.fg('dim', 'Press (c) to customize this theme - copies colors to widgets'));
        }
        if (this.host.getSettings().colorLevel === 1) {
            lines.push(
                '',
                theme.fg('warning', '⚠ 16 color mode themes have a very limited palette, we recommend switching color level in Terminal Options')
            );
        }
        return lines;
    }

    invalidate(): void {
        this.list.invalidate();
        this.confirm?.invalidate();
    }
}
