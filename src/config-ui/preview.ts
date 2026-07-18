import chalk from 'chalk';
import type {
    ExtensionAPI,
    ExtensionContext,
    Theme
} from '@earendil-works/pi-coding-agent';

import { buildRenderContext } from '../adapter/render-context';
import {
    collectSpeedWindowsSeconds,
    renderStatusLinesWithInfo
} from '../adapter/render-statusline';
import type { Settings } from '../types/Settings';
import {
    stripOscCodes,
    truncateStyledText
} from '../utils/ansi';
import { updateColorMap } from '../utils/colors';

/** Left indent applied to each rendered preview line (matches upstream StatusLinePreview). */
const PREVIEW_INDENT = '  ';

export interface PreviewResult {
    /** Framed panel lines ready to render (header + indented status lines). */
    lines: string[];
    /** True when any status line was truncated at the preview width. */
    anyTruncated: boolean;
}

/**
 * Render the live status-line preview panel for the configuration modal.
 *
 * The status line is drawn through the same renderer the footer uses, so the
 * preview is faithful. Because the widgets colour their output via chalk's
 * global level, this syncs chalk to the *working* colour level (and rebuilds
 * the captured colour map) before rendering — the modal replaces the footer
 * while open, so this cannot corrupt a concurrently rendered footer, and the
 * command handler restores the runtime level after the modal closes.
 */
export function renderPreviewPanel(
    theme: Theme,
    pi: ExtensionAPI,
    ctx: ExtensionContext,
    settings: Settings,
    width: number
): PreviewResult {
    if (chalk.level !== settings.colorLevel) {
        chalk.level = settings.colorLevel;
        updateColorMap();
    }

    const availableWidth = Math.max(0, width - PREVIEW_INDENT.length);
    const context = buildRenderContext(pi, ctx, {
        width: availableWidth,
        isPreview: true,
        minimalist: settings.minimalistMode,
        gitCacheTtlSeconds: settings.gitCacheTtlSeconds,
        speedWindowsSeconds: collectSpeedWindowsSeconds(settings.lines)
    });

    const { lines: statusLines, anyTruncated } = renderStatusLinesWithInfo(settings, context);

    const header = truncateStyledText(
        `${theme.fg('muted', '❯')} ${theme.fg('dim', 'Preview  (ctrl+s to save configuration at any time)')}`,
        width,
        { ellipsis: true }
    );

    const lines: string[] = [header];
    if (statusLines.length === 0) {
        lines.push(theme.fg('dim', `${PREVIEW_INDENT}(no widgets configured — add some in Edit Lines)`));
    } else {
        for (const line of statusLines) {
            lines.push(PREVIEW_INDENT + truncateStyledText(stripOscCodes(line), availableWidth, { ellipsis: true }));
        }
    }

    return { lines, anyTruncated };
}
