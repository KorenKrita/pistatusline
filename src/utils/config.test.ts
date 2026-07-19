import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
    CURRENT_VERSION,
    DEFAULT_SETTINGS,
    type Settings
} from '../types/Settings';

import {
    getConfigLoadError,
    initConfigPath,
    loadSettingsSync,
    saveSettings
} from './config';

let tmpDir: string;
let configPath: string;

beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pistatusline-config-'));
    configPath = path.join(tmpDir, 'pistatusline.json');
    initConfigPath(configPath);
});

afterEach(() => {
    initConfigPath(); // restore the default (getAgentDir-based) path
    fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('DEFAULT_SETTINGS', () => {
    test('defaults flexMode to full: a pi footer owns its whole width', () => {
        expect(DEFAULT_SETTINGS.flexMode).toBe('full');
    });
});

describe('loadSettingsSync', () => {
    test('first run: seeds the file with defaults and reports no error', () => {
        expect(fs.existsSync(configPath)).toBe(false);

        const settings = loadSettingsSync();

        expect(settings).toEqual(DEFAULT_SETTINGS);
        expect(getConfigLoadError()).toBeNull();
        expect(fs.existsSync(configPath)).toBe(true);

        const onDisk = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        expect(onDisk.version).toBe(CURRENT_VERSION);
    });

    test('malformed JSON: returns defaults, records the reason, leaves the file untouched', () => {
        const garbage = '{ this is not valid json ]';
        fs.writeFileSync(configPath, garbage, 'utf-8');

        const settings = loadSettingsSync();

        expect(settings).toEqual(DEFAULT_SETTINGS);
        expect(getConfigLoadError()).toBe('pistatusline.json is not valid JSON');
        // The unreadable file is preserved verbatim for the user to repair.
        expect(fs.readFileSync(configPath, 'utf-8')).toBe(garbage);
    });

    test('valid JSON of the wrong shape: returns defaults, records the reason, leaves the file untouched', () => {
        const wrongShape = JSON.stringify({ colorLevel: 'not-a-number', lines: 'nope' }, null, 2);
        fs.writeFileSync(configPath, wrongShape, 'utf-8');

        const settings = loadSettingsSync();

        expect(settings).toEqual(DEFAULT_SETTINGS);
        expect(getConfigLoadError()).toBe('pistatusline.json is not in a valid format');
        expect(fs.readFileSync(configPath, 'utf-8')).toBe(wrongShape);
    });
});

describe('saveSettings + loadSettingsSync round-trip', () => {
    test('persists a modified settings object and stamps the current version', async () => {
        const modified: Settings = {
            ...DEFAULT_SETTINGS,
            colorLevel: 3,
            minimalistMode: true,
            gitCacheTtlSeconds: 10,
            lines: [
                [{ id: 'a', type: 'model', color: 'green' }],
                [],
                []
            ]
        };

        await saveSettings(modified);

        const loaded = loadSettingsSync();

        expect(getConfigLoadError()).toBeNull();
        expect(loaded.colorLevel).toBe(3);
        expect(loaded.minimalistMode).toBe(true);
        expect(loaded.gitCacheTtlSeconds).toBe(10);
        expect(loaded.lines).toHaveLength(3);
        expect(loaded.lines[0]).toHaveLength(1);

        const widget = loaded.lines[0]?.[0];
        expect(widget?.id).toBe('a');
        expect(widget?.type).toBe('model');
        expect(widget?.color).toBe('green');

        const onDisk = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        expect(onDisk.version).toBe(CURRENT_VERSION);
    });
});
