import { execSync } from 'child_process';

import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { getVisibleText } from '../utils/ansi';

export class CustomCommandWidget implements Widget {
    getDefaultColor(): string { return 'white'; }
    getDescription(): string { return 'Executes a custom shell command and displays output'; }
    getDisplayName(): string { return 'Custom Command'; }
    getCategory(): string { return 'Custom'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const cmd = item.commandPath ?? 'No command';
        const truncatedCmd = cmd.length > 20 ? `${cmd.substring(0, 17)}...` : cmd;
        const displayText = `${this.getDisplayName()} (${truncatedCmd})`;

        // Build modifiers string
        const modifiers: string[] = [];
        if (item.maxWidth) {
            modifiers.push(`max:${item.maxWidth}`);
        }
        if (item.timeout && item.timeout !== 1000) {
            modifiers.push(`timeout:${item.timeout}ms`);
        }
        if (item.preserveColors) {
            modifiers.push('preserve');
        }

        return {
            displayText,
            modifierText: modifiers.length > 0 ? `(${modifiers.join(', ')})` : undefined
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action === 'toggle-preserve') {
            return { ...item, preserveColors: !item.preserveColors };
        }
        return null;
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        if (context.isPreview) {
            return item.commandPath ? `[cmd: ${item.commandPath.substring(0, 20)}${item.commandPath.length > 20 ? '...' : ''}]` : '[No command]';
        } else if (item.commandPath && context.data) {
            try {
                const timeout = item.timeout ?? 1000;
                const jsonInput = JSON.stringify(
                    typeof context.terminalWidth === 'number'
                        ? { ...context.data, terminal_width: context.terminalWidth }
                        : context.data
                );
                let output = execSync(item.commandPath, {
                    encoding: 'utf8',
                    input: jsonInput,
                    timeout: timeout,
                    stdio: ['pipe', 'pipe', 'ignore'],
                    env: process.env,
                    windowsHide: true
                }).trim();

                // Strip ANSI codes if preserveColors is false
                if (!item.preserveColors) {
                    // Strip ANSI/OSC escape sequences and keep only visible text
                    output = getVisibleText(output);
                }

                if (item.maxWidth && output.length > item.maxWidth) {
                    output = output.substring(0, item.maxWidth - 3) + '...';
                }

                return output || null;
            } catch (error) {
                // Provide more specific error messages
                if (error instanceof Error) {
                    const execError = error as Error & {
                        code?: string;
                        signal?: string;
                        status?: number;
                    };
                    if (execError.code === 'ENOENT') {
                        return '[Cmd not found]';
                    } else if (execError.code === 'ETIMEDOUT') {
                        return '[Timeout]';
                    } else if (execError.code === 'EACCES') {
                        return '[Permission denied]';
                    } else if (execError.signal) {
                        return `[Signal: ${execError.signal}]`;
                    } else if (execError.status !== undefined) {
                        return `[Exit: ${execError.status}]`;
                    }
                }
                return '[Error]';
            }
        }
        return null;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'e', label: '(e)dit cmd', action: 'edit-command' },
            { key: 'w', label: '(w)idth', action: 'edit-width' },
            { key: 't', label: '(t)imeout', action: 'edit-timeout' },
            { key: 'p', label: '(p)reserve colors', action: 'toggle-preserve' }
        ];
    }

    // Upstream renders an ink/React command/width/timeout editor here; the pi
    // port rewrites configuration natively (#7), so the JSX editor is stubbed.
    renderEditor(props: WidgetEditorProps): React.ReactElement | null {
        void props;
        return null;
    }

    supportsRawValue(): boolean { return false; }
    supportsColors(item: WidgetItem): boolean {
        // Only supports colors if preserveColors is false
        return !item.preserveColors;
    }
}
