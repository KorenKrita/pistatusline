import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { buildRenderContext } from './adapter/render-context';
import { renderStatusLines } from './adapter/render-statusline';
import { registerConfigCommand } from './config-ui/register';
import { createRuntime } from './config-ui/runtime';
import { loadSettings } from './utils/config';

/**
 * pistatusline — a customizable status line for the pi coding agent.
 *
 * This is a port of ccstatusline (https://github.com/sirmalloc/ccstatusline),
 * MIT © 2025 Matthew Breedlove. See NOTICE for attribution.
 *
 * Registers a TUI footer that renders the ported widget set through the pi
 * data adapter, plus a `/pistatusline` command that opens the configuration
 * modal. The footer and the config UI share one mutable runtime holder, so
 * saving in the modal refreshes the running footer without a session restart.
 */
export default function pistatusline(pi: ExtensionAPI): void {
    const runtime = createRuntime();
    registerConfigCommand(pi, runtime);

    pi.on('session_start', async (_event, ctx) => {
        // Non-TUI modes (e.g. headless `-p`) have no footer to drive.
        if (ctx.mode !== 'tui') return;

        // Load the user's settings from disk, falling back to built-in defaults
        // on first run or when the file is unreadable (see loadSettings).
        // applySettings syncs chalk's global colour level + captured colour map
        // and the windowed-speed sizes the layout requests.
        runtime.applySettings(await loadSettings());

        ctx.ui.setFooter((tui, _theme, footerData) => {
            // Let the config UI trigger a live footer re-render after saving.
            runtime.requestFooterRender = () => tui.requestRender();
            const unsubscribe = footerData.onBranchChange(() => tui.requestRender());
            return {
                dispose: () => {
                    runtime.requestFooterRender = undefined;
                    unsubscribe();
                },
                invalidate() {},
                render(width: number): string[] {
                    const context = buildRenderContext(pi, ctx, {
                        width,
                        minimalist: runtime.settings.minimalistMode,
                        gitCacheTtlSeconds: runtime.settings.gitCacheTtlSeconds,
                        speedWindowsSeconds: runtime.speedWindowsSeconds
                    });
                    return renderStatusLines(runtime.settings, context);
                }
            };
        });
    });
}
