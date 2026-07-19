import { describe, expect, test } from 'bun:test';

import type { SessionEntry } from '@earendil-works/pi-coding-agent';

import type { CompactionRecord } from '../types/RenderContext';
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

function assistantReadEntry(offsetMs: number, path: string): SessionEntry {
    return {
        type: 'message',
        id: `ar${nextId++}`,
        parentId: null,
        timestamp: iso(offsetMs),
        message: {
            role: 'assistant',
            content: [{ type: 'toolCall', id: `tc${nextId++}`, name: 'read', arguments: { path } }]
        }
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
    test('with no live records, counts entries and buckets all as unknown', () => {
        expect(buildCompactionData(entries)).toEqual({
            count: 2,
            byTrigger: { auto: 0, manual: 0, unknown: 2 },
            tokensReclaimed: 0
        });
    });

    test('applies live trigger and reclaimed from the map, keyed by entry id', () => {
        const auto = compactionEntry(40_000, false);
        const manual = compactionEntry(41_000, true);
        const withCompactions: SessionEntry[] = [userEntry(0), auto, manual];
        const compactions = new Map<string, CompactionRecord>([
            [auto.id, { trigger: 'auto', reclaimed: 1200 }],
            [manual.id, { trigger: 'manual', reclaimed: 800 }]
        ]);
        expect(buildCompactionData(withCompactions, compactions)).toEqual({
            count: 2,
            byTrigger: { auto: 1, manual: 1, unknown: 0 },
            tokensReclaimed: 2000
        });
    });

    test('entries missing from the map fall into unknown and add no reclaimed tokens', () => {
        const recorded = compactionEntry(40_000, false);
        const unseen = compactionEntry(41_000, false);
        const compactions = new Map<string, CompactionRecord>([
            [recorded.id, { trigger: 'auto', reclaimed: 500 }]
        ]);
        expect(buildCompactionData([recorded, unseen], compactions)).toEqual({
            count: 2,
            byTrigger: { auto: 1, manual: 0, unknown: 1 },
            tokensReclaimed: 500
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

    test('counts implicit skill use from read tool-calls on skill files', () => {
        const paths = new Map([['/skills/commit/SKILL.md', 'commit']]);
        const withReads: SessionEntry[] = [
            userEntry(0),
            assistantReadEntry(1_000, '/skills/commit/SKILL.md'),
            assistantReadEntry(2_000, '/etc/passwd'),
            assistantReadEntry(3_000, '/skills/commit/SKILL.md')
        ];
        expect(buildSkillsMetrics(withReads, paths)).toEqual({
            totalInvocations: 2,
            uniqueSkills: ['commit'],
            lastSkill: 'commit'
        });
    });

    test('ignores read tool-calls when no skillPaths are provided', () => {
        expect(buildSkillsMetrics([assistantReadEntry(0, '/skills/commit/SKILL.md')])).toEqual({
            totalInvocations: 0,
            uniqueSkills: [],
            lastSkill: null
        });
    });

    test('interleaves explicit and implicit invocations in order', () => {
        const paths = new Map([['/skills/review/SKILL.md', 'review']]);
        const mixed: SessionEntry[] = [
            skillEntry(0, 'commit'),
            assistantReadEntry(1_000, '/skills/review/SKILL.md')
        ];
        expect(buildSkillsMetrics(mixed, paths)).toEqual({
            totalInvocations: 2,
            uniqueSkills: ['commit', 'review'],
            lastSkill: 'review'
        });
    });
});

describe('parseSkillPaths', () => {
    test('maps skill file paths to names, unescaping XML', () => {
        const prompt = [
            '<available_skills>',
            '  <skill>',
            '    <name>commit &amp; push</name>',
            '    <description>d</description>',
            '    <location>/skills/commit/SKILL.md</location>',
            '  </skill>',
            '  <skill>',
            '    <name>review</name>',
            '    <description>d</description>',
            '    <location>/skills/review/SKILL.md</location>',
            '  </skill>',
            '</available_skills>'
        ].join('\n');
        const paths = parseSkillPaths(prompt);
        expect(paths.get('/skills/commit/SKILL.md')).toBe('commit & push');
        expect(paths.get('/skills/review/SKILL.md')).toBe('review');
        expect(paths.size).toBe(2);
    });

    test('returns an empty map when no skills block is present', () => {
        expect(parseSkillPaths('no skills here').size).toBe(0);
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
