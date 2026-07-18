import chalk from 'chalk';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { updateColorMap } from '../utils/colors';

import { ConfigApp, type ConfigResult } from './ConfigApp';
import type { StatuslineRuntime } from './runtime';

/**
 * Register the `/pistatusline` command, which opens the configuration modal.
 *
 * Registered once at extension load. The command handler receives its own
 * session context (`ctx`), which drives both the modal (`ctx.ui.custom`) and
 * the live preview (`buildRenderContext`); the shared {@link StatuslineRuntime}
 * carries the current settings and the live-footer refresh hook.
 */
export function registerConfigCommand(pi: ExtensionAPI, runtime: StatuslineRuntime): void {
    pi.registerCommand('pistatusline', {
        description: 'Configure the pistatusline status line',
        handler: async (_args, ctx) => {
            if (ctx.mode !== 'tui') {
                ctx.ui.notify('pistatusline configuration requires interactive (TUI) mode', 'error');
                return;
            }

            const result = await ctx.ui.custom<ConfigResult>((tui, theme, _keybindings, done) =>
                new ConfigApp({
                    pi,
                    ctx,
                    theme,
                    runtime,
                    requestRender: () => tui.requestRender(),
                    close: done
                }));

            // The preview drives chalk's global colour level while the modal is
            // open; restore it to the (possibly just-saved) runtime level so the
            // footer renders correctly afterwards.
            chalk.level = runtime.settings.colorLevel;
            updateColorMap();

            if (result === 'saved') {
                ctx.ui.notify('pistatusline settings saved', 'info');
            }
        }
    });
}
