import type { Theme } from '@earendil-works/pi-coding-agent';
import { Key, matchesKey } from '@earendil-works/pi-tui';

import { List } from './List';

/**
 * Inline Yes/No confirmation, ported from ccstatusline's `ConfirmDialog`
 * (rendered as a two-entry {@link List}). The owning view draws its own prompt
 * text above this; the confirm only owns the Yes/No choice and the ESC =
 * cancel shortcut. The initial highlight is `Yes`, matching upstream.
 */
export class Confirm {
    private readonly list: List<'yes' | 'no'>;

    constructor(
        theme: Theme,
        private readonly onConfirm: () => void,
        private readonly onCancel: () => void
    ) {
        this.list = new List<'yes' | 'no'>(
            theme,
            [
                { label: 'Yes', value: 'yes' },
                { label: 'No', value: 'no' }
            ],
            { wrapNavigation: true }
        );
        this.list.onSelect = (value) => {
            if (value === 'yes') {
                this.onConfirm();
            } else {
                this.onCancel();
            }
        };
    }

    render(width: number): string[] {
        return this.list.render(width);
    }

    handleInput(data: string): void {
        if (matchesKey(data, Key.escape)) {
            this.onCancel();
            return;
        }
        this.list.handleInput(data);
    }

    invalidate(): void {
        this.list.invalidate();
    }
}
