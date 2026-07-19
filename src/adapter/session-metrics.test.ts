import { describe, expect, test } from 'bun:test';

import type { SessionEntry } from '@earendil-works/pi-coding-agent';

import {
    aggregateSessionUsage,
    buildCompactionData,
    buildSkillsMetrics,
    buildSpeedMetrics,
    buildTokenMetrics,
    computeSessionDurationMs,
    formatSessionDuration
} from './session-metrics';

const BASE = Date.parse('2026-01-01T00:00:00.000Z');
const iso = (offsetMs: number): string => new Date(BASE + offsetMs).toISOString();

interface AssistantUsage {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    cost?: { total?: number };
}

let nextId = 0;
function assistantEntry(offsetMs: number, usage: AssistantUsage): SessionEntry {
    return {
        type: 'message',
        id: `a${nextId++}`,
        parentId: null,
        timestamp: iso(offsetMs),
        message: { role: 'assistant', usage }
    } as unknown as SessionEntry;
}

function userEntry(offsetMs: number): SessionEntry {
    return {
        type: 'message',
        id: `u${nextId++}`,
        parentId: null,
        timestamp: iso(offsetMs),
        message: { role: 'user', content: 'hi' }
    } as unknown as SessionEntry;
}

function compactionEntry(offsetMs: number, fromHook: boolean): SessionEntry {
    return {
        type: 'compaction',
        id: `c${nextId++}`,
        parentId: null,
        timestamp: iso(offsetMs),
        summary: 's',
        firstKeptEntryId: 'x',
        tokensBefore: 1000,
        fromHook
    } as unknown as SessionEntry;
}

function skillEntry(offsetMs: number, name: string): SessionEntry {
    const block = `<skill name="${name}" location="/skills/${name}/SKILL.md">\nbody text\n</skill>`;
    return {
        type: 'message',
        id: `s${nextId++}`,
        parentId: null,
        timestamp: iso(offsetMs),
        message: { role: 'user', content: [{ type: 'text', text: block }] }
    } as unknown as SessionEntry;
}

function skillEntryStringContent(name: string): SessionEntry {
    return {
        type: 'message',
        id: `ss${nextId++}`,
        parentId: null,
        timestamp: iso(0),
        message: { role: 'user', content: `<skill name="${name}" location="/s/${name}/SKILL.md">\nb\n</skill>` }
    } as unknown as SessionEntry;
}

// Shared fixture: two assistant turns, one user turn between, two compactions.
const entries: SessionEntry[] = [
    userEntry(0),
    assistantEntry(10_000, { input: 100, output: 50, cacheRead: 20, cacheWrite: 10, cost: { total: 0.01 } }),
    userEntry(15_000),
    assistantEntry(35_000, { input: 200, output: 80, cacheRead: 0, cacheWrite: 0, cost: { total: 0.02 } }),
    compactionEntry(40_000, false),
    compactionEntry(41_000, true)
];

describe('aggregateSessionUsage', () => {
    test('sums assistant usage only', () => {
        expect(aggregateSessionUsage(entries)).toEqual({
            input: 300,
            output: 130,
            cacheRead: 20,
            cacheWrite: 10,
            cost: 0.03,
            requestCount: 2
        });
    });

    test('empty session yields zeros', () => {
        expect(aggregateSessionUsage([])).toEqual({
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            cost: 0,
            requestCount: 0
        });
    });
});

describe('buildTokenMetrics', () => {
    test('splits cache and uses context tokens for contextLength', () => {
        const totals = aggregateSessionUsage(entries);
        expect(buildTokenMetrics(totals, 1234)).toEqual({
            inputTokens: 300,
            outputTokens: 130,
            cachedTokens: 30,
            cacheReadTokens: 20,
            cacheCreationTokens: 10,
            totalTokens: 460,
            contextLength: 1234
        });
    });

    test('null context tokens fall back to 0', () => {
        expect(buildTokenMetrics(aggregateSessionUsage([]), null).contextLength).toBe(0);
    });
});

describe('buildSpeedMetrics', () => {
    test('session-wide sums durations, input/output, and count', () => {
        expect(buildSpeedMetrics(entries)).toEqual({
            totalDurationMs: 30_000,
            inputTokens: 300,
            outputTokens: 130,
            totalTokens: 430,
            requestCount: 2
        });
    });

    test('windowed excludes responses before sinceMs', () => {
        expect(buildSpeedMetrics(entries, BASE + 20_000)).toEqual({
            totalDurationMs: 20_000,
            inputTokens: 200,
            outputTokens: 80,
            totalTokens: 280,
            requestCount: 1
        });
    });
});

describe('buildCompactionData', () => {
    test('counts compactions and splits trigger by fromHook', () => {
        expect(buildCompactionData(entries)).toEqual({
            count: 2,
            byTrigger: { auto: 1, manual: 1, unknown: 0 },
            tokensReclaimed: 0
        });
    });
});

describe('buildSkillsMetrics', () => {
    test('no skill invocations yields empty metrics', () => {
        expect(buildSkillsMetrics(entries)).toEqual({
            totalInvocations: 0,
            uniqueSkills: [],
            lastSkill: null
        });
    });

    test('counts invocations, dedupes unique first-seen, tracks last', () => {
        const withSkills: SessionEntry[] = [
            userEntry(0),
            skillEntry(1_000, 'commit'),
            skillEntry(2_000, 'review-pr'),
            skillEntry(3_000, 'commit')
        ];
        expect(buildSkillsMetrics(withSkills)).toEqual({
            totalInvocations: 3,
            uniqueSkills: ['commit', 'review-pr'],
            lastSkill: 'commit'
        });
    });

    test('parses a skill block delivered as string content', () => {
        expect(buildSkillsMetrics([skillEntryStringContent('docs')])).toEqual({
            totalInvocations: 1,
            uniqueSkills: ['docs'],
            lastSkill: 'docs'
        });
    });
});
describe('computeSessionDurationMs', () => {
    test('elapsed since first timestamped entry', () => {
        expect(computeSessionDurationMs(entries, BASE + 50_000)).toBe(50_000);
    });

    test('clock skew (negative) collapses to null', () => {
        expect(computeSessionDurationMs(entries, BASE - 1000)).toBeNull();
    });

    test('empty session has no duration', () => {
        expect(computeSessionDurationMs([], BASE)).toBeNull();
    });
});

describe('formatSessionDuration', () => {
    test('formats sub-minute, minutes, hours, and hours+minutes', () => {
        expect(formatSessionDuration(30_000)).toBe('<1m');
        expect(formatSessionDuration(5 * 60_000)).toBe('5m');
        expect(formatSessionDuration(60 * 60_000)).toBe('1hr');
        expect(formatSessionDuration(90 * 60_000)).toBe('1hr 30m');
    });
});
