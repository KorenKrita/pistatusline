/**
 * Pure aggregation helpers that turn pi session entries into the metric shapes
 * the ported widgets read from RenderContext.
 *
 * These functions are intentionally free of any pi runtime dependency (they
 * take a plain SessionEntry[]), so they can be unit-tested in isolation. The
 * pi glue that assembles the full RenderContext lives in ./render-context.ts.
 *
 * Upstream ccstatusline derived these numbers by scanning a Claude Code
 * transcript; that transcript-scanning path is dropped in the pi port. Here we
 * read pi's own assistant-message usage (input/output/cacheRead/cacheWrite/cost)
 * and compaction entries instead.
 */
import { parseSkillBlock } from '@earendil-works/pi-coding-agent';
import type { SessionEntry } from '@earendil-works/pi-coding-agent';

import type { CompactionData, CompactionRecord } from '../types/RenderContext';
import type { SkillsMetrics } from '../types/SkillsMetrics';
import type { SpeedMetrics } from '../types/SpeedMetrics';
import type { TokenMetrics } from '../types/TokenMetrics';

export interface SessionUsageTotals {
    /** Uncached input tokens billed across all assistant responses. */
    input: number;
    /** Output (generated) tokens across all assistant responses. */
    output: number;
    /** Cache-read (hot) prompt tokens across all assistant responses. */
    cacheRead: number;
    /** Cache-creation (cold) prompt tokens across all assistant responses. */
    cacheWrite: number;
    /** Total cost in USD across all assistant responses. */
    cost: number;
    /** Number of assistant responses that contributed usage. */
    requestCount: number;
}

/**
 * Extract the usage block from an assistant message entry, or undefined for any
 * other entry type. Mirrors the narrowing used by pi's own footer helpers.
 */
function readAssistantUsage(
    entry: SessionEntry
): { input: number; output: number; cacheRead: number; cacheWrite: number; cost?: { total?: number } } | undefined {
    if (entry.type !== 'message') {
        return undefined;
    }
    const message = entry.message;
    if (message.role !== 'assistant') {
        return undefined;
    }
    return message.usage;
}

/** Milliseconds since the Unix epoch for an entry, or null when unparseable. */
function entryTimestampMs(entry: SessionEntry): number | null {
    const parsed = Date.parse(entry.timestamp);
    return Number.isFinite(parsed) ? parsed : null;
}

/** Sum assistant-message usage across the whole session. */
export function aggregateSessionUsage(entries: readonly SessionEntry[]): SessionUsageTotals {
    const totals: SessionUsageTotals = {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        cost: 0,
        requestCount: 0
    };

    for (const entry of entries) {
        const usage = readAssistantUsage(entry);
        if (!usage) {
            continue;
        }
        totals.input += usage.input ?? 0;
        totals.output += usage.output ?? 0;
        totals.cacheRead += usage.cacheRead ?? 0;
        totals.cacheWrite += usage.cacheWrite ?? 0;
        totals.cost += usage.cost?.total ?? 0;
        totals.requestCount += 1;
    }

    return totals;
}

/**
 * Build the cumulative TokenMetrics from session usage totals. `contextTokens`
 * is the current context-window occupancy (pi's ctx.getContextUsage().tokens),
 * which is distinct from the cumulative token counts.
 */
export function buildTokenMetrics(
    totals: SessionUsageTotals,
    contextTokens: number | null
): TokenMetrics {
    const cachedTokens = totals.cacheRead + totals.cacheWrite;
    return {
        inputTokens: totals.input,
        outputTokens: totals.output,
        cachedTokens,
        cacheReadTokens: totals.cacheRead,
        cacheCreationTokens: totals.cacheWrite,
        totalTokens: totals.input + totals.output + cachedTokens,
        contextLength: contextTokens ?? 0
    };
}

/**
 * Build SpeedMetrics from assistant responses. When `sinceMs` is provided, only
 * responses at or after that timestamp are counted (used for windowed speed).
 *
 * Per-response duration is approximated as the gap between an assistant entry
 * and the immediately preceding entry (typically the user turn or tool result
 * that triggered it). Non-negative gaps only.
 */
export function buildSpeedMetrics(
    entries: readonly SessionEntry[],
    sinceMs?: number
): SpeedMetrics {
    let totalDurationMs = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let requestCount = 0;
    let previousTimestampMs: number | null = null;

    for (const entry of entries) {
        const timestampMs = entryTimestampMs(entry);
        const usage = readAssistantUsage(entry);

        if (usage) {
            const withinWindow = sinceMs === undefined
                || (timestampMs !== null && timestampMs >= sinceMs);
            if (withinWindow) {
                if (previousTimestampMs !== null && timestampMs !== null && timestampMs >= previousTimestampMs) {
                    totalDurationMs += timestampMs - previousTimestampMs;
                }
                inputTokens += usage.input ?? 0;
                outputTokens += usage.output ?? 0;
                requestCount += 1;
            }
        }

        if (timestampMs !== null) {
            previousTimestampMs = timestampMs;
        }
    }

    return {
        totalDurationMs,
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        requestCount
    };
}

/**
 * Summarize the session's context-compaction events.
 *
 * The COUNT comes from persisted `compaction` entries, so it survives a resume.
 * A persisted entry records neither the trigger nor tokens-after, so the trigger
 * split and reclaimed total come from `compactions` — the live map the
 * `session_compact` handler fills, keyed by compaction entry id (see
 * {@link CompactionRecord} and StatuslineRuntime.compactions). Entries with no
 * record — compacted before the extension loaded, or in a resumed session — fall
 * into the `unknown` bucket and contribute no reclaimed tokens.
 */
export function buildCompactionData(
    entries: readonly SessionEntry[],
    compactions: ReadonlyMap<string, CompactionRecord> = new Map()
): CompactionData {
    let count = 0;
    const byTrigger = { auto: 0, manual: 0, unknown: 0 };
    let tokensReclaimed = 0;

    for (const entry of entries) {
        if (entry.type !== 'compaction') {
            continue;
        }
        count += 1;
        const record = compactions.get(entry.id);
        if (record) {
            byTrigger[record.trigger] += 1;
            tokensReclaimed += record.reclaimed;
        } else {
            byTrigger.unknown += 1;
        }
    }

    return { count, byTrigger, tokensReclaimed };
}

/**
 * Reconstruct skill-invocation metrics from the session's entries.
 *
 * pi persists an explicit `/skill:name` invocation as a user-message entry whose
 * text is the expanded `<skill name="…" location="…">…</skill>` block (built by
 * pi's `_expandSkillCommand`). pi's `parseSkillBlock` extracts the skill name from
 * that block, so scanning user messages reconstructs the invocation history;
 * because entries are persisted, the counts survive a session resume.
 *
 * Only explicit `/skill:` invocations leave such a block. A skill the model uses
 * autonomously (by reading its SKILL.md via the read tool) leaves no block and is
 * not counted here.
 */
export function buildSkillsMetrics(entries: readonly SessionEntry[]): SkillsMetrics {
    const uniqueSkills: string[] = [];
    const seen = new Set<string>();
    let totalInvocations = 0;
    let lastSkill: string | null = null;

    for (const entry of entries) {
        if (entry.type !== 'message' || entry.message.role !== 'user') {
            continue;
        }

        const content = entry.message.content;
        let text: string;
        if (typeof content === 'string') {
            text = content;
        } else {
            text = '';
            for (const part of content) {
                if (part.type === 'text') {
                    text += part.text;
                }
            }
        }

        const block = parseSkillBlock(text);
        if (!block) {
            continue;
        }

        totalInvocations += 1;
        lastSkill = block.name;
        if (!seen.has(block.name)) {
            seen.add(block.name);
            uniqueSkills.push(block.name);
        }
    }

    return { totalInvocations, uniqueSkills, lastSkill };
}

/**
 * Elapsed milliseconds since the first timestamped entry, or null when the
 * session has no parseable start time. Negative results (clock skew) collapse
 * to null.
 */
export function computeSessionDurationMs(
    entries: readonly SessionEntry[],
    now: number
): number | null {
    for (const entry of entries) {
        const timestampMs = entryTimestampMs(entry);
        if (timestampMs !== null) {
            const duration = now - timestampMs;
            return duration >= 0 ? duration : null;
        }
    }
    return null;
}

/**
 * Format an elapsed duration as a compact clock string. Matches the format the
 * Session Clock widget uses for its own `data.cost.total_duration_ms` path so
 * both sources render identically.
 */
export function formatSessionDuration(durationMs: number): string {
    const totalMinutes = Math.floor(durationMs / (1000 * 60));
    if (totalMinutes < 1) {
        return '<1m';
    }

    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    if (hours === 0) {
        return `${minutes}m`;
    }
    if (minutes === 0) {
        return `${hours}hr`;
    }
    return `${hours}hr ${minutes}m`;
}
