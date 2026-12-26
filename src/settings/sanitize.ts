import {
	BUILTIN_WALLPAPERS,
	DENSITIES,
	GLASS_MODES,
	LATER_KINDS,
	LAYOUTS,
	LIMITS,
	MAC_MATERIALS,
	MAX_NAME_LENGTH,
	MAX_PAGE_RULES,
	MAX_SAVED_LOOKS,
	PAGE_FILLS,
	PAGE_FITS,
	PAGE_RULE_KINDS,
	PAGE_SCENES,
	PAGE_SOURCES,
	PERFORMANCE_LEVELS,
	READABILITY_LEVELS,
	REGION_IDS,
	SCHEMA_VERSION,
	VISIBILITY_STATES,
	VISIBILITY_TARGETS,
	WALLPAPER_FITS,
	WALLPAPER_KINDS,
	WINDOWS_MATERIALS,
	defaultData,
	defaultDevicePrefs,
	defaultLook,
	defaultPageGlass,
	type DevicePrefs,
	type GlasspaneData,
	type Look,
	type OptionalColor,
	type PageGlass,
	type PagePicture,
	type PageRule,
	type PageRuleKind,
	type Range,
	type RegionLook,
	type SavedLook,
	type SchemeColors,
} from './model';

/**
 * Nothing from data.json, an imported file or a synced device reaches the DOM
 * without passing through here. Every field is rebuilt from an allow-list:
 * unknown keys disappear, wrong types fall back, numbers are clamped.
 */

type Dict = Record<string, unknown>;

export function isRecord(value: unknown): value is Dict {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dict(value: unknown): Dict {
	return isRecord(value) ? value : {};
}

function bool(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

export function clampNumber(value: unknown, range: Range, fallback: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
	return Math.min(range.max, Math.max(range.min, value));
}

/** Like clampNumber, but keeps 0 as "follow the theme". */
function clampOrZero(value: unknown, range: Range, fallback: number): number {
	return value === 0 ? 0 : clampNumber(value, range, fallback);
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
	return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function normalizeHex(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const text = value.trim().toLowerCase();
	if (/^#[0-9a-f]{6}$/.test(text)) return text;
	const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(text);
	return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : null;
}

/**
 * One font family name. Letters of any script, digits, spaces and a few
 * separators; anything that could close a CSS string or start a function is refused.
 */
export function sanitizeFont(value: unknown): string {
	if (typeof value !== 'string') return '';
	const text = value.trim();
	return text.length <= 80 && /^[\p{L}\p{M}\p{N} ._&+-]*$/u.test(text) ? text : '';
}

/** A path of a sensible length, without control characters and without a part that is empty or leads up or nowhere. */
function isPlainPath(text: string): boolean {
	if (text.length === 0 || text.length > 500) return false;
	if (Array.from(text).some((char) => char < ' ' || char === '\u007f')) return false;
	return !text.split('/').some((part) => part === '..' || part === '.' || part === '');
}

/** A vault-relative path without traversal, drive letters, schemes or control characters. */
export function sanitizeVaultPath(value: unknown): string {
	if (typeof value !== 'string') return '';
	const text = value.trim().replace(/\\/g, '/');
	// No drive letters and no schemes. A path from the root has an empty first part.
	return isPlainPath(text) && !/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : '';
}

/**
 * The path of a note or folder that a rule belongs to. It is only ever compared with
 * paths of the vault, so unusual names stay exactly as they are.
 */
function rulePath(value: unknown): string {
	return typeof value === 'string' && isPlainPath(value) ? value : '';
}

/** The name of a tag without the #. */
export function sanitizeTag(value: unknown): string {
	const tag = rulePath(value).replace(/^#/, '');
	return /[\s#]/.test(tag) ? '' : tag;
}

/** What a rule is about. The one for every note is about no place, so there can be only one. */
function rulePlace(kind: PageRuleKind, value: unknown): string {
	if (kind === 'vault') return '';
	if (kind === 'tag') return sanitizeTag(value);
	return kind === 'style' ? sanitizeName(value) : rulePath(value);
}

export function sanitizeName(value: unknown): string {
	if (typeof value !== 'string') return '';
	// Cut by character, not by code unit, so that an emoji at the limit stays whole.
	return Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, MAX_NAME_LENGTH).join('').trimEnd();
}

function regionLook(value: unknown, base: RegionLook): RegionLook {
	const raw = dict(value);
	const tint = dict(raw.tint);
	return {
		enabled: bool(raw.enabled, base.enabled),
		opacity: clampNumber(raw.opacity, LIMITS.opacity, base.opacity),
		blur: clampNumber(raw.blur, LIMITS.blur, base.blur),
		tint: { light: normalizeHex(tint.light), dark: normalizeHex(tint.dark) },
	};
}

function schemeColors(value: unknown): SchemeColors {
	const raw = dict(value);
	const read = (key: keyof SchemeColors): OptionalColor => normalizeHex(raw[key]);
	return { accent: read('accent'), background: read('background'), surface: read('surface'), text: read('text') };
}

function mapKeys<K extends string, V>(keys: readonly K[], read: (key: K) => V): Record<K, V> {
	return Object.fromEntries(keys.map((key) => [key, read(key)])) as Record<K, V>;
}

export function sanitizeLook(value: unknown): Look {
	const base = defaultLook();
	const raw = dict(value);
	const glass = dict(raw.glass);
	const wallpaper = dict(raw.wallpaper);
	const gradient = dict(wallpaper.gradient);
	const regions = dict(raw.regions);
	const shape = dict(raw.shape);
	const colors = dict(raw.colors);
	const type = dict(raw.type);
	const visibility = dict(raw.visibility);
	return {
		glass: {
			mode: oneOf(glass.mode, GLASS_MODES, base.glass.mode),
			windowsMaterial: oneOf(glass.windowsMaterial, WINDOWS_MATERIALS, base.glass.windowsMaterial),
			macMaterial: oneOf(glass.macMaterial, MAC_MATERIALS, base.glass.macMaterial),
			saturation: clampNumber(glass.saturation, LIMITS.saturation, base.glass.saturation),
			highlight: clampNumber(glass.highlight, LIMITS.highlight, base.glass.highlight),
			shadow: clampNumber(glass.shadow, LIMITS.shadow, base.glass.shadow),
			popouts: bool(glass.popouts, base.glass.popouts),
		},
		wallpaper: {
			kind: oneOf(wallpaper.kind, WALLPAPER_KINDS, base.wallpaper.kind),
			builtin: oneOf(wallpaper.builtin, BUILTIN_WALLPAPERS, base.wallpaper.builtin),
			gradient: {
				from: normalizeHex(gradient.from) ?? base.wallpaper.gradient.from,
				via: normalizeHex(gradient.via) ?? base.wallpaper.gradient.via,
				to: normalizeHex(gradient.to) ?? base.wallpaper.gradient.to,
				angle: clampNumber(gradient.angle, LIMITS.angle, base.wallpaper.gradient.angle),
			},
			image: sanitizeVaultPath(wallpaper.image),
			fit: oneOf(wallpaper.fit, WALLPAPER_FITS, base.wallpaper.fit),
			dim: clampNumber(wallpaper.dim, LIMITS.dim, base.wallpaper.dim),
			blur: clampNumber(wallpaper.blur, LIMITS.wallpaperBlur, base.wallpaper.blur),
		},
		regions: mapKeys(REGION_IDS, (id) => regionLook(regions[id], base.regions[id])),
		shape: {
			layout: oneOf(shape.layout, LAYOUTS, base.shape.layout),
			gap: clampNumber(shape.gap, LIMITS.gap, base.shape.gap),
			corners: clampNumber(shape.corners, LIMITS.corners, base.shape.corners),
			outline: clampNumber(shape.outline, LIMITS.outline, base.shape.outline),
			density: oneOf(shape.density, DENSITIES, base.shape.density),
		},
		colors: { light: schemeColors(colors.light), dark: schemeColors(colors.dark) },
		type: {
			interfaceFont: sanitizeFont(type.interfaceFont),
			textFont: sanitizeFont(type.textFont),
			monospaceFont: sanitizeFont(type.monospaceFont),
			textSize: clampOrZero(type.textSize, LIMITS.textSize, base.type.textSize),
			lineHeight: clampOrZero(type.lineHeight, LIMITS.lineHeight, base.type.lineHeight),
			lineWidth: clampOrZero(type.lineWidth, LIMITS.lineWidth, base.type.lineWidth),
		},
		visibility: mapKeys(VISIBILITY_TARGETS, (id) => oneOf(visibility[id], VISIBILITY_STATES, base.visibility[id])),
	};
}

function pagePicture(value: unknown): PagePicture {
	const base = defaultPageGlass();
	const raw = dict(value);
	return {
		image: sanitizeVaultPath(raw.image),
		zoom: clampNumber(raw.zoom, LIMITS.zoom, base.zoom),
		focusX: clampNumber(raw.focusX, LIMITS.focus, base.focusX),
		focusY: clampNumber(raw.focusY, LIMITS.focus, base.focusY),
	};
}

export function sanitizePageGlass(value: unknown): PageGlass {
	const base = defaultPageGlass();
	const raw = dict(value);
	const dark = pagePicture(raw.dark);
	return {
		source: oneOf(raw.source, PAGE_SOURCES, base.source),
		scene: oneOf(raw.scene, PAGE_SCENES, base.scene),
		...pagePicture(raw),
		dark: dark.image === '' ? null : dark,
		fit: oneOf(raw.fit, PAGE_FITS, base.fit),
		fill: oneOf(raw.fill, PAGE_FILLS, base.fill),
		fillColor: normalizeHex(raw.fillColor),
		blur: clampNumber(raw.blur, LIMITS.blur, base.blur),
		opacity: clampNumber(raw.opacity, LIMITS.opacity, base.opacity),
		tint: normalizeHex(raw.tint),
		refraction: clampNumber(raw.refraction, LIMITS.refraction, base.refraction),
		highlight: clampNumber(raw.highlight, LIMITS.highlight, base.highlight),
		shadow: clampNumber(raw.shadow, LIMITS.shadow, base.shadow),
		depth: clampNumber(raw.depth, LIMITS.depth, base.depth),
		adaptText: bool(raw.adaptText, base.adaptText),
		textColor: normalizeHex(raw.textColor),
		accentColor: normalizeHex(raw.accentColor),
		textShadow: bool(raw.textShadow, base.textShadow),
		margin: clampNumber(raw.margin, LIMITS.pageMargin, base.margin),
		radius: clampNumber(raw.radius, LIMITS.pageRadius, base.radius),
		capsules: bool(raw.capsules, base.capsules),
		cards: bool(raw.cards, base.cards),
		sidebars: bool(raw.sidebars, base.sidebars),
	};
}

function sanitizeId(value: unknown): string {
	return typeof value === 'string' && /^[a-z0-9-]{1,64}$/.test(value) ? value : '';
}

function pageRules(value: unknown): PageRule[] {
	if (!Array.isArray(value)) return [];
	const ids = new Set<string>();
	const targets = new Set<string>();
	const result: PageRule[] = [];
	for (const entry of value) {
		const raw = dict(entry);
		const id = sanitizeId(raw.id);
		const written = oneOf(raw.kind, PAGE_RULE_KINDS, 'note');
		const kind = (written === 'note' && LATER_KINDS.find((later) => id.startsWith(`${later}-`))) || written;
		const path = rulePlace(kind, raw.path);
		// The app does not tell capital letters apart in a tag.
		const target = `${kind}:${kind === 'tag' ? path.toLowerCase() : path}`;
		if (!id || (!path && kind !== 'vault') || ids.has(id) || targets.has(target)) continue;
		ids.add(id);
		targets.add(target);
		result.push({ id, kind, path, glass: sanitizePageGlass(raw.glass) });
		if (result.length === MAX_PAGE_RULES) break;
	}
	return result;
}

function savedLooks(value: unknown): SavedLook[] {
	if (!Array.isArray(value)) return [];
	const seen = new Set<string>();
	const result: SavedLook[] = [];
	for (const entry of value) {
		const raw = dict(entry);
		const name = sanitizeName(raw.name);
		const id = sanitizeId(raw.id);
		if (!name || !id || seen.has(id)) continue;
		seen.add(id);
		result.push({ id, name, look: sanitizeLook(raw.look) });
		if (result.length === MAX_SAVED_LOOKS) break;
	}
	return result;
}

export function sanitizeData(value: unknown): GlasspaneData {
	const base = defaultData();
	const raw = dict(value);
	return {
		schema: SCHEMA_VERSION,
		enabled: bool(raw.enabled, base.enabled),
		look: sanitizeLook(raw.look),
		saved: savedLooks(raw.saved),
		pages: pageRules(raw.pages),
		readability: oneOf(raw.readability, READABILITY_LEVELS, base.readability),
		confirmRisky: bool(raw.confirmRisky, base.confirmRisky),
		respectSystem: bool(raw.respectSystem, base.respectSystem),
	};
}

export function sanitizeDevicePrefs(value: unknown): DevicePrefs {
	const base = defaultDevicePrefs();
	const raw = dict(value);
	return {
		performance: oneOf(raw.performance, PERFORMANCE_LEVELS, base.performance),
		saveBattery: bool(raw.saveBattery, base.saveBattery),
		allowNative: bool(raw.allowNative, base.allowNative),
	};
}
