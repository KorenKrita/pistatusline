/**
 * Multi-line status-line render driver for the pi footer.
 *
 * Ports the render loop from ccstatusline's CLI entry point (which was not
 * ported wholesale, being Claude-Code specific). It pre-renders every widget
 * once, computes shared column widths for alignment, then renders each
 * configured line while carrying separator / powerline continuity indices
 * across lines. Lines with no visible content are skipped and do not advance
 * the continuity indices, matching upstream behaviour.
 *
 * The CLI-only output massaging is intentionally dropped: NBSP substitution
 * (a VSCode/Claude-Code terminal-trimming workaround), the leading reset that
 * fought Claude Code's dim styling, the invalid-config warning badge, and the
 * update-message block have no place in a pi footer, which renders the returned
 * strings directly.
 */
import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type { WidgetItem } from '../types/Widget';
import { getVisibleText } from '../utils/ansi';
import { advanceGlobalPowerlineThemeIndex } from '../utils/powerline-theme-index';
import {
    calculateMaxWidthsFromPreRendered,
    countPowerlineStartCapSlots,
    preRenderAllWidgets,
    renderStatusLineWithInfo
} from '../utils/renderer';
import { advanceGlobalSeparatorIndex } from '../utils/separator-index';
import {
    getWidgetSpeedWindowSeconds,
    isWidgetSpeedWindowEnabled
} from '../utils/speed-window';

const SPEED_WIDGET_TYPES = new Set<string>(['input-speed', 'output-speed', 'total-speed']);

/**
 * Collect the distinct speed-window sizes (seconds) requested by configured
 * speed widgets. buildRenderContext precomputes one windowed SpeedMetrics per
 * value. Session-average speed widgets (window 0) need no windowed metric and
 * are skipped, as are non-speed widgets.
 */
export function collectSpeedWindowsSeconds(lines: WidgetItem[][]): number[] {
    const windows = new Set<number>();
    for (const line of lines) {
        for (const widget of line) {
            if (!SPEED_WIDGET_TYPES.has(widget.type)) {
                continue;
            }
            if (isWidgetSpeedWindowEnabled(widget)) {
                windows.add(getWidgetSpeedWindowSeconds(widget));
            }
        }
    }
    return [...windows];
}

/** Result of rendering the full multi-line status line. */
export interface RenderStatusLinesResult {
    /** One string per emitted line (each may contain ANSI escapes). */
    lines: string[];
    /** True when any emitted line was truncated to fit the render width. */
    anyTruncated: boolean;
}

/**
 * Render the full multi-line status line, reporting whether any emitted line
 * was truncated to fit the render width. The config preview surfaces this to
 * warn the user; the footer path uses the {@link renderStatusLines} shorthand
 * and ignores the flag.
 */
export function renderStatusLinesWithInfo(
    settings: Settings,
    context: RenderContext
): RenderStatusLinesResult {
    const lines = settings.lines;
    const preRenderedLines = preRenderAllWidgets(lines, settings, context);
    const preCalculatedMaxWidths = calculateMaxWidthsFromPreRendered(preRenderedLines, settings);

    const output: string[] = [];
    let anyTruncated = false;
    let globalSeparatorIndex = 0;
    let globalPowerlineThemeIndex = 0;
    let globalPowerlineStartCapIndex = 0;

    for (let i = 0; i < lines.length; i++) {
        const lineItems = lines[i];
        if (!lineItems || lineItems.length === 0) {
            continue;
        }

        const preRenderedWidgets = preRenderedLines[i] ?? [];
        const lineContext: RenderContext = {
            ...context,
            lineIndex: i,
            globalSeparatorIndex,
            globalPowerlineThemeIndex,
            globalPowerlineStartCapIndex
        };

        const { line, wasTruncated } = renderStatusLineWithInfo(
            lineItems,
            settings,
            lineContext,
            preRenderedWidgets,
            preCalculatedMaxWidths
        );

        // Only emit lines with visible text, and only advance the continuity
        // indices for emitted lines — matching the upstream CLI driver.
        if (getVisibleText(line).trim().length === 0) {
            continue;
        }

        output.push(line);
        if (wasTruncated) {
            anyTruncated = true;
        }

        globalSeparatorIndex = advanceGlobalSeparatorIndex(globalSeparatorIndex, lineItems, preRenderedWidgets);
        if (settings.powerline.enabled) {
            globalPowerlineStartCapIndex += countPowerlineStartCapSlots(lineItems, preRenderedWidgets);
        }
        if (settings.powerline.enabled && settings.powerline.continueThemeAcrossLines) {
            globalPowerlineThemeIndex = advanceGlobalPowerlineThemeIndex(globalPowerlineThemeIndex, preRenderedWidgets);
        }
    }

    return { lines: output, anyTruncated };
}

/**
 * Render the full multi-line status line for a pi footer. Returns one string
 * per emitted line (each may contain ANSI escapes); empty lines are omitted.
 */
export function renderStatusLines(settings: Settings, context: RenderContext): string[] {
    return renderStatusLinesWithInfo(settings, context).lines;
}
