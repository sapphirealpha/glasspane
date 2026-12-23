import type { Look } from './model';
import { sanitizeLook, sanitizeName } from './sanitize';

/** Looks as files that people pass around. Import trusts nothing about the text it gets. */

const FORMAT = 'glasspane-look';
const VERSION = 1;
/** An export is a few kB, so anything near this size is something else. */
const MAX_BYTES = 100_000;

export type ImportError = 'too-large' | 'not-json' | 'not-a-look' | 'newer-version';

export type ImportResult = { ok: true; name: string; look: Look } | { ok: false; error: ImportError };

export function exportLook(name: string, look: Look): string {
	return JSON.stringify({ format: FORMAT, version: VERSION, name: sanitizeName(name), look: portable(look) }, null, '\t');
}

export function importLook(text: string): ImportResult {
	if (isTooLarge(text)) return { ok: false, error: 'too-large' };
	let file: unknown;
	try {
		file = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return { ok: false, error: 'not-json' };
	}
	if (!isRecord(file) || file.format !== FORMAT || typeof file.version !== 'number') return { ok: false, error: 'not-a-look' };
	// Judged before the look itself, because a later version may store it differently.
	if (file.version > VERSION) return { ok: false, error: 'newer-version' };
	if (file.version !== VERSION || !isRecord(file.look)) return { ok: false, error: 'not-a-look' };
	return { ok: true, name: sanitizeName(file.name), look: portable(file.look) };
}

function isTooLarge(text: string): boolean {
	return text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The image path is private and points to a file that exists in one vault only. */
function portable(value: unknown): Look {
	const look = sanitizeLook(value);
	const { kind } = look.wallpaper;
	return { ...look, wallpaper: { ...look.wallpaper, kind: kind === 'image' ? 'builtin' : kind, image: '' } };
}
