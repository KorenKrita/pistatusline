/**
 * Thinking-effort normalization, extracted from upstream ccstatusline's
 * `jsonl-metadata` module. Only the pure normalization helper and its types are
 * kept in the pi port; the Claude-transcript scanning (`getTranscriptThinkingEffort`)
 * is intentionally dropped. The pi adapter fills `context.data.effort` from
 * `pi.getThinkingLevel()`, and the Thinking Effort widget normalizes that value
 * through `normalizeThinkingEffort`.
 */
const KNOWN_THINKING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
const KNOWN_THINKING_EFFORTS_SET: ReadonlySet<string> = new Set(KNOWN_THINKING_EFFORTS);
export type TranscriptThinkingEffort = typeof KNOWN_THINKING_EFFORTS[number];

export interface ResolvedThinkingEffort {
    value: string;
    known: boolean;
}

const UNKNOWN_EFFORT_PATTERN = /^(?=.*[a-z0-9])[a-z0-9-]{2,20}$/;

export function normalizeThinkingEffort(value: string | undefined): ResolvedThinkingEffort | undefined {
    if (!value) {
        return undefined;
    }

    const normalized = value.toLowerCase();
    if (KNOWN_THINKING_EFFORTS_SET.has(normalized)) {
        return { value: normalized, known: true };
    }

    if (UNKNOWN_EFFORT_PATTERN.test(normalized)) {
        return { value: normalized, known: false };
    }

    return undefined;
}
