import type { CompactionData } from '../types/RenderContext';

/**
 * Shared zeroed compaction stats used as the render fallback when no compaction
 * data is available for the current session. Treat as read-only.
 *
 * The upstream ccstatusline version also computes stats by scanning a Claude
 * Code transcript for `compact_boundary` markers; that transcript-scanning path
 * is intentionally dropped in the pi port. The pi adapter supplies
 * `context.compactionData` from pi's own session state instead.
 */
export const ZERO_COMPACTION_STATS: CompactionData = Object.freeze({
    count: 0,
    byTrigger: Object.freeze({ auto: 0, manual: 0, unknown: 0 }),
    tokensReclaimed: 0
});
