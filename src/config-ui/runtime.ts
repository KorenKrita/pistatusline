import chalk from 'chalk';

import { collectSpeedWindowsSeconds } from '../adapter/render-statusline';
import type { CompactionRecord } from '../types/RenderContext';
import { DEFAULT_SETTINGS, type Settings } from '../types/Settings';
import { updateColorMap } from '../utils/colors';

/**
 * Live state shared between the footer (set per session in `session_start`) and
 * the `/pistatusline` configuration command (registered once at load time).
 *
 * pi has no extension-scoped storage API, so the footer reads its layout from a
 * single mutable holder rather than a value captured in a closure. When the
 * config UI saves, it calls {@link StatuslineRuntime.applySettings} to push the
 * new settings into the running footer without a session restart.
 */
export interface StatuslineRuntime {
    /** The settings the footer renders from. Never mutate in place; replace via applySettings. */
    settings: Settings;
    /** Speed-window sizes (seconds) the current layout requests; derived from settings.lines. */
    speedWindowsSeconds: number[];
    /**
     * Compactions observed live this process, keyed by compaction entry id.
     * Populated by the `session_compact` handler; read by buildCompactionData to
     * supply the trigger split and reclaimed-token totals that persisted entries
     * cannot. Accumulates across sessions in one process; buildCompactionData only
     * looks up ids present in the current session, so stale ids never inflate counts.
     */
    compactions: Map<string, CompactionRecord>;
    /** Set by the footer factory so the config UI can trigger a live re-render; cleared on dispose. */
    requestFooterRender?: () => void;
    /**
     * Adopt a new settings object as the live layout: recompute the speed
     * windows, sync chalk's global colour level and the captured colour map
     * (COLOR_MAP records the level when built), and ask the footer to re-render.
     */
    applySettings(next: Settings): void;
}

/** Create the shared runtime holder, seeded with built-in defaults until session_start loads from disk. */
export function createRuntime(): StatuslineRuntime {
    return {
        settings: DEFAULT_SETTINGS,
        speedWindowsSeconds: [],
        compactions: new Map(),
        applySettings(next: Settings): void {
            this.settings = next;
            this.speedWindowsSeconds = collectSpeedWindowsSeconds(next.lines);
            chalk.level = next.colorLevel;
            updateColorMap();
            this.requestFooterRender?.();
        }
    };
}
