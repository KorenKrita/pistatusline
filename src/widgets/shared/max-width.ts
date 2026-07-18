import type {
    CustomKeybind,
    WidgetEditorProps,
    WidgetItem
} from '../../types/Widget';
import { truncateStyledText } from '../../utils/ansi';

export const MAX_WIDTH_ACTION = 'edit-max-width';

const MAX_WIDTH_KEYBIND: CustomKeybind = {
    key: 'w',
    label: '(w)idth',
    action: MAX_WIDTH_ACTION
};

export function getMaxWidthKeybind(): CustomKeybind {
    return MAX_WIDTH_KEYBIND;
}

export function getMaxWidthModifier(item: WidgetItem): string | null {
    return item.maxWidth ? `max:${item.maxWidth}` : null;
}

// Caps a widget's rendered text to maxWidth visible columns, appending an
// ellipsis. ANSI- and OSC8-aware via truncateStyledText, so callers may pass
// already-styled text; for hyperlinked widgets prefer truncating the visible
// label before wrapping so the link target stays intact.
export function applyMaxWidth(text: string, maxWidth: number | undefined): string {
    return maxWidth && maxWidth > 0 ? truncateStyledText(text, maxWidth, { ellipsis: true }) : text;
}

// The upstream ccstatusline max-width editor is an ink/React component. The pi
// port rewrites configuration natively (#7); the pure rendering helpers above
// are kept and the JSX editor entry point is stubbed to null.
export function renderMaxWidthEditor(_props: WidgetEditorProps): React.ReactElement | null {
    return null;
}
