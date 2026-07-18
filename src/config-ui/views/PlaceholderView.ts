import { Key, matchesKey } from '@earendil-works/pi-tui';

import type { ConfigHost, ConfigView } from '../types';

/**
 * Temporary stand-in for a screen not yet ported. The navigation shell (#7a)
 * routes to these so the menu flow can be exercised end to end; each is
 * replaced by its real view as the remaining #7 steps land.
 */
export class PlaceholderView implements ConfigView {
    constructor(
        private readonly host: ConfigHost,
        private readonly title: string
    ) {}

    render(width: number): string[] {
        const { theme } = this.host;
        void width;
        return [
            theme.bold(this.title),
            '',
            theme.fg('muted', 'This screen is not implemented yet.'),
            '',
            theme.fg('dim', '← esc to go back')
        ];
    }

    handleInput(data: string): void {
        if (matchesKey(data, Key.escape) || matchesKey(data, Key.left)) {
            this.host.navigate('main');
        }
    }
}
