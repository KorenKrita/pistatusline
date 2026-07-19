import * as fs from 'fs';
import * as path from 'path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';

import {
    CURRENT_VERSION,
    SettingsSchema,
    type Settings
} from '../types/Settings';
import { upgradeLegacyWidgetTypes } from './widgets';

// Use fs.promises directly (always available in modern Node.js)
const writeFile = fs.promises.writeFile;
const mkdir = fs.promises.mkdir;
const rename = fs.promises.rename;
const unlink = fs.promises.unlink;
const lstat = fs.promises.lstat;
const readlink = fs.promises.readlink;
const realpath = fs.promises.realpath;

// pistatusline settings live alongside pi's own agent config, under the
// directory pi hands out via getAgentDir() (e.g. ~/.pi/agent). Resolved lazily
// so importing this module has no side effects; tests point it elsewhere via
// initConfigPath().
function defaultSettingsPath(): string {
    return path.join(getAgentDir(), 'pistatusline.json');
}

let customSettingsPath: string | null = null;
let lastLoadError: string | null = null;

export function getConfigLoadError(): string | null {
    return lastLoadError;
}

export function initConfigPath(filePath?: string): void {
    customSettingsPath = filePath ? path.resolve(filePath) : null;
}

export function getConfigPath(): string {
    return customSettingsPath ?? defaultSettingsPath();
}

interface SettingsPaths {
    configDir: string;
    settingsPath: string;
}

interface AtomicWriteTarget {
    targetPath: string;
    tempDir: string;
}

function getSettingsPaths(): SettingsPaths {
    const settingsPath = getConfigPath();
    return {
        configDir: path.dirname(settingsPath),
        settingsPath
    };
}

function getErrorCode(error: unknown): string | undefined {
    return typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : undefined;
}

async function resolveSymlinkTarget(linkPath: string): Promise<string> {
    try {
        return await realpath(linkPath);
    } catch (error) {
        if (getErrorCode(error) !== 'ENOENT') {
            throw error;
        }

        const linkTarget = await readlink(linkPath);
        return path.resolve(path.dirname(linkPath), linkTarget);
    }
}

async function resolveAtomicWriteTarget(paths: SettingsPaths): Promise<AtomicWriteTarget> {
    try {
        const stats = await lstat(paths.settingsPath);
        if (!stats.isSymbolicLink()) {
            return {
                targetPath: paths.settingsPath,
                tempDir: paths.configDir
            };
        }

        const targetPath = await resolveSymlinkTarget(paths.settingsPath);
        return {
            targetPath,
            tempDir: path.dirname(targetPath)
        };
    } catch (error) {
        if (getErrorCode(error) === 'ENOENT') {
            return {
                targetPath: paths.settingsPath,
                tempDir: paths.configDir
            };
        }

        throw error;
    }
}

async function writeSettingsJson(settings: unknown, paths: SettingsPaths): Promise<void> {
    await mkdir(paths.configDir, { recursive: true });

    // Write to a unique temp file in the same directory, then atomically rename
    // over the target. A concurrent reader (e.g. the statusline render path firing
    // mid-save) sees either the complete old file or the complete new file, never a
    // torn write. Symlinked config files are followed so the link itself survives.
    const writeTarget = await resolveAtomicWriteTarget(paths);
    const tempPath = path.join(
        writeTarget.tempDir,
        `${path.basename(writeTarget.targetPath)}.${process.pid}.${Date.now()}.tmp`
    );
    try {
        await writeFile(tempPath, JSON.stringify(settings, null, 2), 'utf-8');
        await rename(tempPath, writeTarget.targetPath);
    } catch (error) {
        try {
            await unlink(tempPath);
        } catch { /* best-effort cleanup; ignore */ }
        throw error;
    }
}

function inMemoryDefaults(): Settings {
    // Defaults held in memory only (version included via the schema default).
    // Returned on recovery without writing, so a malformed file is preserved.
    return SettingsSchema.parse({});
}

function seedDefaultSettingsSync(paths: SettingsPaths): Settings {
    const defaults = inMemoryDefaults();
    try {
        fs.mkdirSync(paths.configDir, { recursive: true });
        // First-run seed only: the file does not exist yet, so a direct write has
        // no concurrent reader of a prior version to tear. Rewrites from the config
        // UI go through the atomic writeSettingsJson (temp file + rename).
        fs.writeFileSync(paths.settingsPath, JSON.stringify(defaults, null, 2), 'utf-8');
    } catch {
        // Best-effort: if the initial file cannot be persisted (e.g. a read-only
        // directory), surface it via getConfigLoadError and keep running on the
        // in-memory defaults. The next clean run retries the write.
        lastLoadError = 'pistatusline.json could not be created';
    }

    return defaults;
}

/**
 * Load pistatusline settings from disk, synchronously.
 *
 * Synchronous by contract: the footer is registered inside pi's synchronous
 * `session_start` emit window (see src/index.ts), where the built-in footer is
 * still the last UI child. Awaiting a file read there would defer setFooter past
 * that window and mis-anchor the footer into the scroll area. A local config read
 * is cheap, so a blocking read is the right trade.
 *
 * Recovery contract: if the file cannot be read or fails validation, this NEVER
 * overwrites it — it returns built-in defaults in memory, records the reason (see
 * getConfigLoadError), and leaves the file untouched for the user to fix. The file
 * is written only when it is missing (first run), via a direct synchronous seed;
 * rewrites from the config UI go through the atomic writeSettingsJson.
 *
 * No config-version migration is performed: this is a fresh port with no legacy
 * on-disk history. A version field is still written (see saveSettings) and read
 * back, but older shapes are simply validated against the current schema — unknown
 * fields are dropped and missing fields defaulted; anything that fails validation
 * falls back to defaults without touching the file. Legacy widget-type aliases are
 * still normalised (see upgradeLegacyWidgetTypes), matching the widget runtime.
 */
export function loadSettingsSync(): Settings {
    lastLoadError = null;
    const paths = getSettingsPaths();

    try {
        // First run: no file yet, so seed it with the defaults.
        if (!fs.existsSync(paths.settingsPath))
            return seedDefaultSettingsSync(paths);

        let rawData: unknown;
        try {
            rawData = JSON.parse(fs.readFileSync(paths.settingsPath, 'utf-8'));
        } catch {
            lastLoadError = 'pistatusline.json is not valid JSON';
            return inMemoryDefaults();
        }

        // Parse with the main schema, which applies all defaults.
        const result = SettingsSchema.safeParse(rawData);
        if (!result.success) {
            lastLoadError = 'pistatusline.json is not in a valid format';
            return inMemoryDefaults();
        }

        return {
            ...result.data,
            lines: upgradeLegacyWidgetTypes(result.data.lines)
        };
    } catch {
        lastLoadError = 'pistatusline.json could not be read';
        return inMemoryDefaults();
    }
}

export async function saveSettings(settings: Settings): Promise<void> {
    const paths = getSettingsPaths();

    // Always stamp the current schema version on save.
    const settingsWithVersion = {
        ...settings,
        version: CURRENT_VERSION
    };

    await writeSettingsJson(settingsWithVersion, paths);
}
