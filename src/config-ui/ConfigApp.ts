import type {
    ExtensionAPI,
    ExtensionContext,
    Theme
} from '@earendil-works/pi-coding-agent';
import {
    type Component,
    Key,
    matchesKey,
    truncateToWidth
} from '@earendil-works/pi-tui';

import type { Settings } from '../types/Settings';
import { getConfigLoadError, saveSettings } from '../utils/config';

import type { StatuslineRuntime } from './runtime';
import { renderPreviewPanel } from './preview';
import type {
    ConfigHost,
    ConfigView,
    FlashTone,
    ViewId
} from './types';
import { ColorMenuView } from './views/ColorMenuView';
import { GlobalOverridesView } from './views/GlobalOverridesView';
import { ItemsEditorView } from './views/ItemsEditorView';
import { LineSelectorView } from './views/LineSelectorView';
import { MainMenuView } from './views/MainMenuView';
import { PlaceholderView } from './views/PlaceholderView';
import { PowerlineSetupView } from './views/PowerlineSetupView';
import { TerminalOptionsView } from './views/TerminalOptionsView';
import { TerminalWidthView } from './views/TerminalWidthView';

/** How the modal closed. */
export type ConfigResult = 'saved' | 'cancelled';

export interface ConfigAppDeps {
    pi: ExtensionAPI;
    ctx: ExtensionContext;
    theme: Theme;
    runtime: StatuslineRuntime;
    /** Re-render the modal (wired to the TUI's requestRender). */
    requestRender: () => void;
    /** Resolve the modal promise and restore the normal UI. */
    close: (result: ConfigResult) => void;
}

interface FlashMessage {
    text: string;
    tone: FlashTone;
}

const VIEW_TITLES: Record<ViewId, string> = {
    main: 'Main Menu',
    lines: 'Edit Lines',
    items: 'Edit Items',
    colorLines: 'Edit Colors',
    colors: 'Edit Colors',
    terminalConfig: 'Terminal Options',
    terminalWidth: 'Terminal Width',
    globalOverrides: 'Global Overrides',
    powerline: 'Powerline Setup'
};

/**
 * Root of the configuration modal. Ports ccstatusline's `App`: it owns the
 * working settings, the active screen, and the shared per-menu selection
 * memory, and always draws the title + live preview above the active view. A
 * single {@link Component} hosts the whole tool (one `ctx.ui.custom` call), so
 * navigation is a view swap rather than a stack of nested modals.
 */
export class ConfigApp implements Component, ConfigHost {
    readonly theme: Theme;

    private working: Settings;
    private readonly originalJson: string;
    private view: ViewId = 'main';
    private activeView: ConfigView;
    private selectedLine = 0;
    private readonly menuSelections = new Map<string, number>();
    private flashMessage: FlashMessage | null = null;
    private lastPreviewTruncated = false;
    private closed = false;

    constructor(private readonly deps: ConfigAppDeps) {
        this.theme = deps.theme;
        // Edit a deep copy of the live footer settings; the original is never
        // touched until the user explicitly saves.
        this.working = structuredClone(deps.runtime.settings);
        this.originalJson = JSON.stringify(this.working);
        this.activeView = new MainMenuView(this);
    }

    // --- Component ---------------------------------------------------------

    render(width: number): string[] {
        const lines: string[] = [];

        // Title + flash message.
        let title = this.theme.fg('accent', this.theme.bold('pistatusline')) + this.theme.bold(' Configuration');
        if (this.flashMessage) {
            const tone = this.flashMessage.tone === 'error'
                ? 'error'
                : this.flashMessage.tone === 'warning' ? 'warning' : 'success';
            title += '  ' + this.theme.fg(tone, this.flashMessage.text);
        }
        lines.push(truncateToWidth(title, width));

        const configError = getConfigLoadError();
        if (configError) {
            lines.push(truncateToWidth(this.theme.fg('error', `⚠ ${configError}`), width));
        }

        // Live preview (also records truncation for the main-menu warning).
        const preview = renderPreviewPanel(this.theme, this.deps.pi, this.deps.ctx, this.working, width);
        this.lastPreviewTruncated = preview.anyTruncated;
        lines.push(...preview.lines, '');

        // Active screen.
        lines.push(...this.activeView.render(width));

        return lines.map((line) => truncateToWidth(line, width));
    }

    handleInput(data: string): void {
        // Ctrl+S saves from any screen (matching the preview hint).
        if (matchesKey(data, Key.ctrl('s'))) {
            this.saveAndExit();
            return;
        }
        this.activeView.handleInput(data);
    }

    invalidate(): void {
        this.activeView.invalidate?.();
    }

    // --- ConfigHost --------------------------------------------------------

    getSettings(): Settings {
        return this.working;
    }

    setSettings(next: Settings): void {
        this.working = next;
        this.requestRender();
    }

    getSelectedLine(): number {
        return this.selectedLine;
    }

    setSelectedLine(line: number): void {
        this.selectedLine = line;
    }

    navigate(view: ViewId): void {
        this.view = view;
        this.flashMessage = null;
        this.activeView = this.createView(view);
        this.requestRender();
    }

    getMenuSelection(key: string): number {
        return this.menuSelections.get(key) ?? 0;
    }

    setMenuSelection(key: string, index: number): void {
        this.menuSelections.set(key, index);
    }

    requestRender(): void {
        this.deps.requestRender();
    }

    flash(text: string, tone: FlashTone): void {
        this.flashMessage = { text, tone };
        this.requestRender();
    }

    hasChanges(): boolean {
        return JSON.stringify(this.working) !== this.originalJson;
    }

    isPreviewTruncated(): boolean {
        return this.lastPreviewTruncated;
    }

    saveAndExit(): void {
        void this.doSaveAndExit();
    }

    exit(): void {
        this.finish('cancelled');
    }

    // --- internals ---------------------------------------------------------

    private createView(view: ViewId): ConfigView {
        switch (view) {
            case 'main':
                return new MainMenuView(this);
            case 'lines':
                return new LineSelectorView(this, 'edit');
            case 'colorLines':
                return new LineSelectorView(this, 'colors');
            case 'items':
                return new ItemsEditorView(this);
            case 'colors':
                return new ColorMenuView(this);
            case 'powerline':
                return new PowerlineSetupView(this);
            case 'terminalConfig':
                return new TerminalOptionsView(this);
            case 'terminalWidth':
                return new TerminalWidthView(this);
            case 'globalOverrides':
                return new GlobalOverridesView(this);
            default:
                return new PlaceholderView(this, VIEW_TITLES[view]);
        }
    }

    private async doSaveAndExit(): Promise<void> {
        try {
            await saveSettings(this.working);
        } catch {
            this.flash('✗ Could not save configuration', 'error');
            return;
        }
        // Push the saved settings into the running footer (colour level, speed
        // windows, and a re-render) before closing.
        this.deps.runtime.applySettings(this.working);
        this.finish('saved');
    }

    private finish(result: ConfigResult): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.deps.close(result);
    }
}
