import { defaultPageGlass, type Look, type PageGlass } from './model';
import { isRecord, sanitizeLook, sanitizeName, sanitizePageGlass } from './sanitize';

/** Looks, and styles for pages, as files that people pass around. Import trusts nothing about the text it gets. */

const LOOK_FORMAT = 'glasspane-look';
const STYLE_FORMAT = 'glasspane-style';
const VERSION = 1;
/** An export is a few kB, so anything near this size is something else. */
const MAX_BYTES = 100_000;

export type ImportError = 'too-large' | 'not-json' | 'wrong-kind' | 'newer-version';

type Failure = { ok: false; error: ImportError };
export type ImportResult = { ok: true; name: string; look: Look } | Failure;
export type StyleImportResult = { ok: true; name: string; glass: PageGlass } | Failure;

function pack(format: string, name: string, content: Record<string, unknown>): string {
	return JSON.stringify({ format, version: VERSION, name: sanitizeName(name), ...content }, null, '\t');
}

export function exportLook(name: string, look: Look): string {
	return pack(LOOK_FORMAT, name, { look: portable(look) });
}

export function exportStyle(name: string, glass: PageGlass): string {
	return pack(STYLE_FORMAT, name, { glass: portableGlass(glass) });
}

export function importLook(text: string): ImportResult {
	const file = unpack(text, LOOK_FORMAT, 'look');
	return file.ok ? { ok: true, name: file.name, look: portable(file.content) } : file;
}

export function importStyle(text: string): StyleImportResult {
	const file = unpack(text, STYLE_FORMAT, 'glass');
	return file.ok ? { ok: true, name: file.name, glass: portableGlass(file.content) } : file;
}

function unpack(text: string, format: string, key: string): { ok: true; name: string; content: unknown } | Failure {
	if (isTooLarge(text)) return { ok: false, error: 'too-large' };
	let file: unknown;
	try {
		file = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return { ok: false, error: 'not-json' };
	}
	if (!isRecord(file) || file.format !== format || typeof file.version !== 'number') return { ok: false, error: 'wrong-kind' };
	// Judged before the content itself, because a later version may store it differently.
	if (file.version > VERSION) return { ok: false, error: 'newer-version' };
	if (file.version !== VERSION || !isRecord(file[key])) return { ok: false, error: 'wrong-kind' };
	return { ok: true, name: sanitizeName(file.name), content: file[key] };
}

function isTooLarge(text: string): boolean {
	return text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES;
}

/** The image path is private and points to a file that exists in one vault only. */
function portable(value: unknown): Look {
	const look = sanitizeLook(value);
	const { kind } = look.wallpaper;
	return { ...look, wallpaper: { ...look.wallpaper, kind: kind === 'image' ? 'builtin' : kind, image: '' } };
}

/** The same for the pictures of a page, and for how they lie there, which says nothing about any other picture. */
function portableGlass(value: unknown): PageGlass {
	const { source, ...glass } = sanitizePageGlass(value);
	const { image, zoom, focusX, focusY, dark } = defaultPageGlass();
	return { ...glass, source: source === 'image' ? 'scene' : source, image, zoom, focusX, focusY, dark };
}
