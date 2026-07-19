import { Key, matchesKey, wrapTextWithAnsi } from '@earendil-works/pi-tui';

import type { ColorLevel } from '../../types/ColorLevel';
import { List, type ListItemInput } from '../components/List';
import type { ConfigHost, ConfigView } from '../types';

type TerminalOptionsValue = 'width' | 'colorLevel';

const SUBTITLE = 'Configure terminal-specific settings for optimal display';

/** Advance the chalk colour level 0 → 1 → 2 → 3 → 0. Ported from ccstatusline. */
export function getNextColorLevel(level: ColorLevel): ColorLevel {
    return ((level + 1) % 4) as ColorLevel;
}

/** Human-readable colour-level name, shown as the Color Level sublabel. */
export function getColorLevelLabel(level: ColorLevel): string {
    switch (level) {
        case 0:
            return 'No Color';
        case 1:
            return 'Basic';
        case 3:
            return 'Truecolor';
        case 2:
        default:
            return '256 Color (default)';
    }
}

function buildItems(colorLevel: ColorLevel): ListItemInput<TerminalOptionsValue>[] {
    return [
        {
            label: '◱ Terminal Width',
            value: 'width',
            description:
                'Configure how the status line uses available terminal width and when it should compact.'
        },
        {
            label: '▓ Color Level',
            sublabel: `(${getColorLevelLabel(colorLevel)})`,
            value: 'colorLevel',
            description: [
                'Color level affects how colors are rendered:',
                '• Truecolor: Full 24-bit RGB colors (16.7M colors)',
                '• 256 Color: Extended color palette (256 colors)',
                '• Basic: Standard 16-color terminal palette',
                '• No Color: Disables all color output'
            ].join('\n')
        }
    ];
}

/**
 * Terminal Options menu, ported from ccstatusline's `TerminalOptionsMenu`. Two
 * entries: Terminal Width (opens the dedicated width screen) and Color Level
 * (cycles the chalk colour level in place). The colour level lives in the
 * working settings; the live preview owns syncing chalk's global level and the
 * captured colour map from it (see {@link renderPreviewPanel}), so this view
 * only mutates the setting and lets the next render reflect it.
 *
 * Unlike upstream, cycling the colour level is non-destructive: custom hex /
 * ansi256 widget colours stay in settings and are downsampled by chalk at the
 * new level, so upstream's "custom colours will be reset" warning and its
 * sanitize pass are intentionally not ported (see implementation-notes #7e).
 */
export class TerminalOptionsView implements ConfigView {
    private readonly list: List<TerminalOptionsValue>;
    private lastColorLevel: ColorLevel;

    constructor(private readonly host: ConfigHost) {
        this.lastColorLevel = host.getSettings().colorLevel;
        this.list = new List<TerminalOptionsValue>(host.theme, buildItems(this.lastColorLevel), {
            initialSelection: host.getMenuSelection('terminalConfig'),
            showBackButton: true,
            wrapNavigation: true
        });
        this.list.onSelectionChange = (_value, index) => host.setMenuSelection('terminalConfig', index);
        this.list.onSelect = (value) => this.onSelect(value);
    }

    private onSelect(value: TerminalOptionsValue | 'back'): void {
        switch (value) {
            case 'width':
                this.host.navigate('terminalWidth');
                break;
            case 'colorLevel': {
                const settings = this.host.getSettings();
                this.host.setSettings({ ...settings, colorLevel: getNextColorLevel(settings.colorLevel) });
                break;
            }
            case 'back':
                this.host.navigate('main');
                break;
        }
    }

    private syncItems(): void {
        const colorLevel = this.host.getSettings().colorLevel;
        if (colorLevel !== this.lastColorLevel) {
            this.lastColorLevel = colorLevel;
            this.list.setItems(buildItems(colorLevel), { showBackButton: true });
        }
    }

    render(width: number): string[] {
        this.syncItems();

        const { theme } = this.host;
        const lines: string[] = [theme.bold('Terminal Options'), ''];
        for (const wrapped of wrapTextWithAnsi(SUBTITLE, Math.max(1, width))) {
            lines.push(wrapped);
        }
        lines.push('');
        lines.push(...this.list.render(width));
        return lines;
    }

    handleInput(data: string): void {
        if (matchesKey(data, Key.escape)) {
            this.host.navigate('main');
            return;
        }
        this.list.handleInput(data);
    }

    invalidate(): void {
        this.list.invalidate();
    }
}
