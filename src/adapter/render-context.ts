/**
 * Adapter that builds a ccstatusline RenderContext from pi's session context.
 *
 * This is the bridge between pi's native data (model, context usage, session
 * usage, cwd, thinking level, compaction) and the ported widget/renderer
 * subsystem, which expects the Claude-Code-shaped RenderContext.
 *
 * Anthropic-specific inputs that pi does not provide (weekly/rate-limit usage,
 * block timers) are left null by design — the widgets that consumed them were
 * cut from the port. `skillsMetrics` is populated from both explicit `/skill:name`
 * calls and implicit skill use (the model reading a skill's SKILL.md), recovered
 * from session entries (see buildSkillsMetrics / parseSkillPaths). Line/theme
 * cycling indices (lineIndex, globalSeparatorIndex, ...) are owned by the
 * multi-line render driver (#6), not by this adapter.
 */
import { VERSION } from '@earendil-works/pi-coding-agent';
import type {
    ExtensionAPI,
    ExtensionContext
} from '@earendil-works/pi-coding-agent';

import type { CompactionRecord, RenderContext } from '../types/RenderContext';
import type { StatusJSON } from '../types/StatusJSON';

import {
    aggregateSessionUsage,
    buildCompactionData,
    buildSkillsMetrics,
    buildSpeedMetrics,
    buildTokenMetrics,
    computeSessionDurationMs,
    formatSessionDuration,
    parseSkillPaths
} from './session-metrics';

export interface BuildRenderContextOptions {
    /** Rendering width for this line (from the footer render(width) callback). */
    width?: number | null;
    /** True only for the config preview; runtime footer rendering passes false. */
    isPreview?: boolean;
    /** Force raw (label-less) widget values. */
    minimalist?: boolean;
    /** TTL for the git command cache used by git widgets. */
    gitCacheTtlSeconds?: number;
    /**
     * Window sizes (seconds) that configured speed widgets request. A windowed
     * SpeedMetrics is computed for each; the session-average lives on
     * `speedMetrics`. Empty/omitted means no windowed widgets are configured.
     */
    speedWindowsSeconds?: readonly number[];
    /**
     * Compactions observed live this process, keyed by compaction entry id
     * (StatuslineRuntime.compactions). Supplies the trigger split and reclaimed
     * tokens that persisted compaction entries lack. Omitted in tests/preview.
     */
    compactions?: ReadonlyMap<string, CompactionRecord>;
    /** Injectable clock for deterministic tests. Defaults to Date.now(). */
    now?: number;
}

/**
 * Assemble a RenderContext for the current pi session state.
 *
 * @param pi  The extension API (for pi.getThinkingLevel()).
 * @param ctx The session context captured in the footer factory.
 */
export function buildRenderContext(
    pi: ExtensionAPI,
    ctx: ExtensionContext,
    options: BuildRenderContextOptions = {}
): RenderContext {
    const now = options.now ?? Date.now();
    const entries = ctx.sessionManager.getEntries();
    const usage = aggregateSessionUsage(entries);

    const contextUsage = ctx.getContextUsage();
    const model = ctx.model;

    const cwd = ctx.sessionManager.getCwd();
    const contextTokens = contextUsage?.tokens ?? null;
    const contextPercent = contextUsage?.percent ?? null;
    const rawContextWindow = contextUsage?.contextWindow ?? model?.contextWindow ?? 0;
    const contextWindowSize = rawContextWindow > 0 ? rawContextWindow : null;

    const data: StatusJSON = {
        session_id: ctx.sessionManager.getSessionId(),
        cwd,
        workspace: { current_dir: cwd, project_dir: cwd },
        version: VERSION,
        effort: { level: pi.getThinkingLevel() },
        context_window: {
            context_window_size: contextWindowSize,
            current_usage: contextTokens,
            used_percentage: contextPercent
        },
        ...(model ? { model: { id: model.id, display_name: model.name } } : {}),
        // Cost only appears once at least one assistant response has billed, so
        // the widget stays hidden before the first turn instead of showing $0.00.
        ...(usage.requestCount > 0 ? { cost: { total_cost_usd: usage.cost } } : {})
    };

    const hasContext = usage.requestCount > 0 || contextTokens !== null;
    const tokenMetrics = hasContext ? buildTokenMetrics(usage, contextTokens) : null;
    const speedMetrics = usage.requestCount > 0 ? buildSpeedMetrics(entries) : null;

    const windowedSpeedMetrics: Record<string, ReturnType<typeof buildSpeedMetrics>> = {};
    for (const windowSeconds of options.speedWindowsSeconds ?? []) {
        if (windowSeconds > 0) {
            windowedSpeedMetrics[String(windowSeconds)] = buildSpeedMetrics(
                entries,
                now - windowSeconds * 1000
            );
        }
    }

    const durationMs = computeSessionDurationMs(entries, now);

    return {
        data,
        tokenMetrics,
        speedMetrics,
        windowedSpeedMetrics: Object.keys(windowedSpeedMetrics).length > 0
            ? windowedSpeedMetrics
            : null,
        usageData: null,
        sessionDuration: durationMs !== null ? formatSessionDuration(durationMs) : null,
        sessionName: ctx.sessionManager.getSessionName() ?? null,
        blockMetrics: null,
        skillsMetrics: buildSkillsMetrics(entries, parseSkillPaths(ctx.getSystemPrompt())),
        compactionData: buildCompactionData(entries, options.compactions),
        terminalWidth: options.width ?? null,
        isPreview: options.isPreview ?? false,
        minimalist: options.minimalist ?? false,
        gitCacheTtlSeconds: options.gitCacheTtlSeconds
    };
}
