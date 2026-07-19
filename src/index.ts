import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { buildRenderContext } from './adapter/render-context';
import { renderStatusLines } from './adapter/render-statusline';
import { registerConfigCommand } from './config-ui/register';
import { createRuntime } from './config-ui/runtime';
import { loadSettingsSync } from './utils/config';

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

    pi.on('session_start', (_event, ctx) => {
        // Non-TUI modes (e.g. headless `-p`) have no footer to drive.
        if (ctx.mode !== 'tui') return;

        // Load settings and register the footer SYNCHRONOUSLY — do not await here.
        //
        // pi assembles its interactive container tree during startup and adds its
        // built-in footer as one of the last children right before it emits
        // session_start. ctx.ui.setFooter works by removeChild(builtin) +
        // addChild(custom), and the TUI renders children top-to-bottom, so our
        // footer only lands at the bottom while the built-in footer is still the
        // last child — i.e. within this synchronous emit window. Any await (or
        // setTimeout) defers the call past that window, after which our footer is
        // appended into the scroll area above the editor instead of replacing the
        // bottom footer. loadSettingsSync keeps the first render correct (no
        // default→real flicker) while staying synchronous. (Verified against pi
        // 0.80.10; matches the approach of @narumitw/pi-statusline. See
        // implementation-notes.html.)
        runtime.applySettings(loadSettingsSync());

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
