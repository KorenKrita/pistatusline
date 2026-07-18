/**
 * Pure progress-bar renderer used by the Context Bar widget.
 *
 * In upstream ccstatusline this lived alongside the Claude usage-fetch/window
 * machinery in the `usage` module barrel. The pi port keeps only this pure
 * visual helper; all Anthropic usage-API fetching is intentionally dropped.
 */
export function makeUsageProgressBar(percent: number, width = 15): string {
    const filled = Math.round((percent / 100) * width);
    const empty = width - filled;
    return '[' + '█'.repeat(filled) + '░'.repeat(empty) + ']';
}
