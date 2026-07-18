import type { Theme } from '@earendil-works/pi-coding-agent';

import type { Settings } from '../types/Settings';

/**
 * Every screen the configuration modal can show. Mirrors the upstream
 * ccstatusline `AppScreen` union, minus the Claude-Code-only screens (install,
 * manageInstallation, uninstallOptions, updates, refreshInterval, flowNotice)
 * which were cut from the port.
 */
export type ViewId =
    | 'main'
    | 'lines'
    | 'items'
    | 'colorLines'
    | 'colors'
    | 'terminalConfig'
    | 'terminalWidth'
    | 'globalOverrides'
    | 'powerline'
    | 'powerlineSeparators'
    | 'powerlineTheme';

/** Tone for the transient flash message shown beside the title. */
export type FlashTone = 'success' | 'error' | 'warning';

/**
 * A single screen of the configuration modal. The root {@link ConfigApp}
 * delegates rendering and keyboard input to the active view and always draws
 * the title + live preview above it. Views read and mutate shared state, and
 * drive navigation, through the injected {@link ConfigHost}.
 */
export interface ConfigView {
    /** Render this view's body. `width` is the modal width already available for content. */
    render(width: number): string[];
    /** Handle a keypress while this view is active. */
    handleInput(data: string): void;
    /** Drop any cached render state (called on theme change). */
    invalidate?(): void;
}

/** Factory that builds a view once, wired to the host. */
export type ViewFactory = (host: ConfigHost) => ConfigView;

/**
 * The capabilities the root modal exposes to its views: shared working
 * settings, navigation, per-menu selection memory, flash messages, and the
 * save / exit terminal actions. Mirrors the props ccstatusline's `App` threads
 * into each screen component.
 */
export interface ConfigHost {
    /** pi theme for chrome styling (accent/muted/dim/…), independent of the status-line colour level. */
    readonly theme: Theme;

    /** The mutable working copy of settings being edited. */
    getSettings(): Settings;
    /** Replace the working settings and request a re-render. Marks the session as changed. */
    setSettings(next: Settings): void;

    /** The line index shared by the line/items/colours screens. */
    getSelectedLine(): number;
    setSelectedLine(line: number): void;

    /** Switch the active screen. */
    navigate(view: ViewId): void;

    /** Restore the selection index a menu had when the user last left it. */
    getMenuSelection(key: string): number;
    setMenuSelection(key: string, index: number): void;

    /** Re-render the modal now. */
    requestRender(): void;
    /** Show a transient message beside the title until the next navigation. */
    flash(text: string, tone: FlashTone): void;

    /** True when the working settings differ from the snapshot taken when the modal opened. */
    hasChanges(): boolean;

    /** True when the most recent preview render truncated any line to fit. */
    isPreviewTruncated(): boolean;

    /** Persist the working settings, push them to the live footer, and close the modal. */
    saveAndExit(): void;
    /** Close the modal, discarding unsaved edits. */
    exit(): void;
}
