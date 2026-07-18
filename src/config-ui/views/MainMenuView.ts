import { Key, matchesKey } from '@earendil-works/pi-tui';

import { List, type ListItemInput } from '../components/List';
import type { ConfigHost, ConfigView } from '../types';

const GITHUB_REPO_URL = 'github.com/sirmalloc/ccstatusline';

/**
 * Main menu of the configuration modal. Ports ccstatusline's MainMenu, dropping
 * the Claude-Code-only entries (Install / Manage Installation / Check Updates /
 * Configure Status Line) that have no meaning for a pi extension.
 */
type MainMenuValue =
    | 'lines'
    | 'colors'
    | 'powerline'
    | 'terminalConfig'
    | 'globalOverrides'
    | 'save'
    | 'exit'
    | 'starGithub';

function buildItems(hasChanges: boolean): ListItemInput<MainMenuValue>[] {
    const items: ListItemInput<MainMenuValue>[] = [
        {
            label: '📝 Edit Lines',
            value: 'lines',
            description:
                'Configure any number of status lines with various widgets like model info, git status, and token usage'
        },
        {
            label: '🎨 Edit Colors',
            value: 'colors',
            description:
                'Customize colors for each widget including foreground, background, and bold styling'
        },
        {
            label: '⚡ Powerline Setup',
            value: 'powerline',
            description:
                'Configure Powerline separators and themes for enhanced visual separators in your status line'
        },
        '-',
        {
            label: '💻 Terminal Options',
            value: 'terminalConfig',
            description: 'Configure color level, flex mode, and terminal width for optimal display'
        },
        {
            label: '🌐 Global Overrides',
            value: 'globalOverrides',
            description:
                'Set global padding, separators, and color overrides that apply to all widgets'
        },
        '-'
    ];

    if (hasChanges) {
        items.push(
            {
                label: '💾 Save & Exit',
                value: 'save',
                description: 'Save all changes and exit the configuration tool'
            },
            {
                label: '❌ Exit without saving',
                value: 'exit',
                description: 'Exit without saving your changes'
            }
        );
    } else {
        items.push({
            label: '🚪 Exit',
            value: 'exit',
            description: 'Exit the configuration tool'
        });
    }

    items.push(
        '-',
        {
            label: '⭐ Like ccstatusline? Star us on GitHub',
            value: 'starGithub',
            description:
                'pistatusline is a port of ccstatusline (MIT © 2025 Matthew Breedlove). Show the upstream repository.'
        }
    );

    return items;
}

export class MainMenuView implements ConfigView {
    private readonly list: List<MainMenuValue>;
    private lastHasChanges: boolean;

    constructor(private readonly host: ConfigHost) {
        this.lastHasChanges = host.hasChanges();
        this.list = new List<MainMenuValue>(host.theme, buildItems(this.lastHasChanges), {
            initialSelection: host.getMenuSelection('main'),
            wrapNavigation: true
        });
        this.list.onSelectionChange = (_value, index) => host.setMenuSelection('main', index);
        this.list.onSelect = (value) => this.onSelect(value);
    }

    private onSelect(value: MainMenuValue | 'back'): void {
        switch (value) {
            case 'lines':
                this.host.navigate('lines');
                break;
            case 'colors':
                this.host.navigate('colorLines');
                break;
            case 'powerline':
                this.host.navigate('powerline');
                break;
            case 'terminalConfig':
                this.host.navigate('terminalConfig');
                break;
            case 'globalOverrides':
                this.host.navigate('globalOverrides');
                break;
            case 'save':
                this.host.saveAndExit();
                break;
            case 'exit':
            case 'back':
                this.host.exit();
                break;
            case 'starGithub':
                this.host.flash(`⭐ ${GITHUB_REPO_URL}`, 'success');
                break;
        }
    }

    private syncItems(): void {
        const hasChanges = this.host.hasChanges();
        if (hasChanges !== this.lastHasChanges) {
            this.lastHasChanges = hasChanges;
            this.list.setItems(buildItems(hasChanges));
        }
    }

    render(width: number): string[] {
        this.syncItems();

        const lines: string[] = [];
        if (this.host.isPreviewTruncated() && this.host.getSettings().flexMode === 'full-minus-40') {
            lines.push(
                this.host.theme.fg(
                    'warning',
                    '⚠ Some lines are truncated — see Terminal Options → Terminal Width'
                ),
                ''
            );
        }

        lines.push(this.host.theme.bold('Main Menu'), '');
        lines.push(...this.list.render(width));
        return lines;
    }

    handleInput(data: string): void {
        if (matchesKey(data, Key.escape)) {
            this.host.exit();
            return;
        }
        this.list.handleInput(data);
    }

    invalidate(): void {
        this.list.invalidate();
    }
}
