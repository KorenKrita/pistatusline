import chalk from 'chalk';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { buildRenderContext } from './adapter/render-context';
import {
    collectSpeedWindowsSeconds,
    renderStatusLines
} from './adapter/render-statusline';
import { updateColorMap } from './utils/colors';
import { loadSettings } from './utils/config';

/**
 * pistatusline — a customizable status line for the pi coding agent.
 *
 * This is a port of ccstatusline (https://github.com/sirmalloc/ccstatusline),
 * MIT © 2025 Matthew Breedlove. See NOTICE for attribution.
 *
 * Registers a TUI footer that renders the ported widget set through the pi
 * data adapter. The widget layout, colours, and behaviour come from the
 * user's on-disk settings (loaded via loadSettings); native configuration
 * lands in a later step.
 */
export default function pistatusline(pi: ExtensionAPI): void {
    pi.on('session_start', async (_event, ctx) => {
        // Non-TUI modes (e.g. headless `-p`) have no footer to drive.
        if (ctx.mode !== 'tui') return;

        // Load the user's settings from disk, falling back to built-in defaults
        // on first run or when the file is unreadable (see loadSettings). This
        // drives the layout, colour level, powerline config, minimalist mode, and
        // git cache TTL below.
        const settings = await loadSettings();

        // ccstatusline widgets colour their output through chalk, whose global
        // level gates whether any ANSI is emitted and at what depth. The
        // upstream CLI/TUI entry points set this at startup; neither was ported,
        // so the footer sets it here. settings.colorLevel already uses chalk's
        // 0-3 scale. COLOR_MAP captures the level when built, so rebuild it.
        chalk.level = settings.colorLevel;
        updateColorMap();

        // Speed widgets request windowed metrics; scan the (fixed) layout once.
        const speedWindowsSeconds = collectSpeedWindowsSeconds(settings.lines);

        ctx.ui.setFooter((tui, _theme, footerData) => {
            const unsubscribe = footerData.onBranchChange(() => tui.requestRender());
            return {
                dispose: unsubscribe,
                invalidate() {},
                render(width: number): string[] {
                    const context = buildRenderContext(pi, ctx, {
                        width,
                        minimalist: settings.minimalistMode,
                        gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
                        speedWindowsSeconds
                    });
                    return renderStatusLines(settings, context);
                }
            };
        });
    });
}
