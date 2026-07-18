import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';

export class SessionNameWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Shows the pi session name (set via session rename)'; }
    getDisplayName(): string { return 'Session Name'; }
    getCategory(): string { return 'Session'; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        void settings;
        if (context.isPreview) {
            return item.rawValue ? 'my-session' : 'Session: my-session';
        }

        // pi stores the session name in session_info entries, surfaced by the
        // adapter as context.sessionName. (Upstream scanned the Claude transcript
        // for custom-title lines, which pi's session format never contains.)
        const sessionName = context.sessionName;
        if (!sessionName) {
            return null;
        }

        return item.rawValue ? sessionName : `Session: ${sessionName}`;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
