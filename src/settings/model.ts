/**
 * The data model. A `Look` is everything that travels in a preset; `GlasspaneData`
 * is what lands in data.json; `DevicePrefs` stays in local storage because it
 * depends on the machine rather than on taste.
 */

export const REGION_IDS = [
	'ribbon',
	'sidebarLeft',
	'sidebarRight',
	'tabs',
	'editor',
	'statusBar',
	'menus',
	'palette',
	'dialogs',
	'settings',
] as const;
export type RegionId = (typeof REGION_IDS)[number];

/** Regions that float above the workspace. They need a different blur pipeline in native mode. */
export const FLOATING_REGIONS = ['menus', 'palette', 'dialogs'] as const satisfies readonly RegionId[];
export type FloatingRegionId = (typeof FLOATING_REGIONS)[number];

export function isFloating(id: RegionId): id is FloatingRegionId {
	return (FLOATING_REGIONS as readonly RegionId[]).includes(id);
}

/** Regions that hold text to be read. They lie on the background colour, the others on the surface colour. */
const ON_BACKGROUND: readonly RegionId[] = ['editor', 'palette', 'dialogs', 'settings'];

export function isOnBackground(id: RegionId): boolean {
	return ON_BACKGROUND.includes(id);
}

export const GLASS_MODES = ['off', 'wallpaper', 'native'] as const;
export type GlassMode = (typeof GLASS_MODES)[number];

export const WINDOWS_MATERIALS = ['acrylic', 'mica', 'tabbed'] as const;
export type WindowsMaterial = (typeof WINDOWS_MATERIALS)[number];

export const MAC_MATERIALS = ['sidebar', 'under-window', 'hud', 'fullscreen-ui', 'content'] as const;
export type MacMaterial = (typeof MAC_MATERIALS)[number];

export const WALLPAPER_KINDS = ['builtin', 'gradient', 'image'] as const;
export type WallpaperKind = (typeof WALLPAPER_KINDS)[number];

export const BUILTIN_WALLPAPERS = ['aurora', 'dusk', 'lagoon', 'ember', 'mist', 'graphite', 'blossom', 'paper'] as const;
export type BuiltinWallpaper = (typeof BUILTIN_WALLPAPERS)[number];

export const WALLPAPER_FITS = ['cover', 'contain', 'tile'] as const;
export type WallpaperFit = (typeof WALLPAPER_FITS)[number];

export const LAYOUTS = ['theme', 'cards'] as const;
export type Layout = (typeof LAYOUTS)[number];

export const DENSITIES = ['theme', 'compact', 'comfortable'] as const;
export type Density = (typeof DENSITIES)[number];

export const VISIBILITY_TARGETS = ['ribbon', 'statusBar', 'viewHeader', 'navButtons', 'vaultProfile', 'tabActions', 'scrollbars'] as const;
export type VisibilityTarget = (typeof VISIBILITY_TARGETS)[number];

export const VISIBILITY_STATES = ['show', 'fade', 'hide'] as const;
export type VisibilityState = (typeof VISIBILITY_STATES)[number];

export const READABILITY_LEVELS = ['off', 'relaxed', 'standard', 'strict'] as const;
export type ReadabilityLevel = (typeof READABILITY_LEVELS)[number];

export const PERFORMANCE_LEVELS = ['full', 'light'] as const;
export type PerformanceLevel = (typeof PERFORMANCE_LEVELS)[number];

/** Lowercase `#rrggbb`, or null for "follow the theme". */
export type OptionalColor = string | null;

export interface SchemePair<T> {
	light: T;
	dark: T;
}

export interface RegionLook {
	enabled: boolean;
	/** Surface opacity in percent. 100 is solid. */
	opacity: number;
	/** Blur radius in px. Ignored for docked regions in native mode, where the OS blurs. */
	blur: number;
	tint: SchemePair<OptionalColor>;
}

export interface SchemeColors {
	accent: OptionalColor;
	background: OptionalColor;
	surface: OptionalColor;
	text: OptionalColor;
}

export interface Look {
	glass: {
		mode: GlassMode;
		windowsMaterial: WindowsMaterial;
		macMaterial: MacMaterial;
		/** Percent, 100 is neutral. */
		saturation: number;
		/** Strength of the bright edge line, percent. */
		highlight: number;
		/** Strength of the drop shadow, percent. */
		shadow: number;
		/** Style pop-out windows as well as the main window. */
		popouts: boolean;
	};
	wallpaper: {
		kind: WallpaperKind;
		builtin: BuiltinWallpaper;
		gradient: { from: string; via: string; to: string; angle: number };
		/** Vault-relative path. Never exported. */
		image: string;
		fit: WallpaperFit;
		/** How much of the theme background covers the wallpaper, percent. */
		dim: number;
		blur: number;
	};
	regions: Record<RegionId, RegionLook>;
	shape: {
		layout: Layout;
		/** Space between cards in px. */
		gap: number;
		/** Corner scale in percent of Obsidian's default radii. 100 leaves the theme's corners alone. */
		corners: number;
		/** Outline of cards and floating panels in px. */
		outline: number;
		density: Density;
	};
	colors: SchemePair<SchemeColors>;
	type: {
		interfaceFont: string;
		textFont: string;
		monospaceFont: string;
		/** Note text size in px, 0 follows the app. */
		textSize: number;
		/** Unitless line height times 100, 0 follows the theme. */
		lineHeight: number;
		/** Readable line width in px, 0 follows the theme. */
		lineWidth: number;
	};
	visibility: Record<VisibilityTarget, VisibilityState>;
}

export const PAGE_SCENES = ['ribbons', 'ridge', 'orbs', 'dunes', 'lights'] as const;
export type PageScene = (typeof PAGE_SCENES)[number];

export const PAGE_SOURCES = ['scene', 'image'] as const;
export type PageSource = (typeof PAGE_SOURCES)[number];

/** A picture of the user's own covers the page, which cuts something of it off, or shows whole, which leaves room beside it. */
export const PAGE_FITS = ['cover', 'contain'] as const;
export type PageFit = (typeof PAGE_FITS)[number];

/** What goes into the room beside it. */
export const PAGE_FILLS = ['extend', 'mirror', 'color'] as const;
export type PageFill = (typeof PAGE_FILLS)[number];

/** A picture of the user's own, and how it lies on the page. */
export interface PagePicture {
	/** Vault-relative path. */
	image: string;
	/** Size of the picture in percent of what `fit` gives. */
	zoom: number;
	/** Which part of the picture shows, or where on the page it lies, percent: 0 is all the way to the left or up. */
	focusX: number;
	focusY: number;
}

/** Glass on the notes the user picks. It is drawn once per page and size, never live. */
export interface PageGlass extends PagePicture {
	source: PageSource;
	scene: PageScene;
	/** Another picture for dark mode. Null shows the same one in both. */
	dark: PagePicture | null;
	fit: PageFit;
	fill: PageFill;
	/** Null takes a color from the edge of the picture. */
	fillColor: OptionalColor;
	/** Blur behind the glass in px. */
	blur: number;
	/** Strength of the veil under the text, percent. */
	opacity: number;
	/** Null takes a color from the wallpaper. */
	tint: OptionalColor;
	/** How strongly the edge bends the wallpaper, percent. */
	refraction: number;
	/** Brightness of the edge, percent. */
	highlight: number;
	/** Percent. */
	shadow: number;
	/** How far the wallpaper seems to lie behind the glass, percent. */
	depth: number;
	/** Text is light or dark as the wallpaper calls for, and has its colors. Otherwise it has those of the theme. */
	adaptText: boolean;
	/** With `adaptText` it gets lighter or darker where it could not be read. Null leaves the choice to the wallpaper or the theme. */
	textColor: OptionalColor;
	/** The same for headings and links. */
	accentColor: OptionalColor;
	/** Text gets a shadow of its own, which keeps it readable on glass that is not blurred. */
	textShadow: boolean;
	/** Wallpaper left free around the glass, px. */
	margin: number;
	radius: number;
	/** Title and buttons float above the page in capsules of their own. */
	capsules: boolean;
	/** Callouts look like cards that lie on the glass. */
	cards: boolean;
	/** The wallpaper fills the main window, and what lies around the notes has glass as well. */
	sidebars: boolean;
}

/**
 * One note, all notes in a folder, all with a tag, or every note that no other rule is about. A style is a glass of the
 * user's own under a name. It is about no note by itself, but notes can name it in their properties.
 */
export const PAGE_RULE_KINDS = ['note', 'folder', 'tag', 'vault', 'style'] as const;
export type PageRuleKind = (typeof PAGE_RULE_KINDS)[number];

/** Kinds that 0.1.1 does not know. It takes them for notes, and writes them back that way, but leaves the id alone. So that says it too. */
export const LATER_KINDS = ['tag', 'style'] as const satisfies readonly PageRuleKind[];

export function ruleId(kind: PageRuleKind): string {
	const id = crypto.randomUUID();
	return (LATER_KINDS as readonly PageRuleKind[]).includes(kind) ? `${kind}-${id}` : id;
}

export interface PageRule {
	id: string;
	kind: PageRuleKind;
	/** Vault-relative path of a note, or of a folder whose notes all get this glass. For a tag its name without the #, and for a style the name of that. */
	path: string;
	glass: PageGlass;
}

export interface SavedLook {
	id: string;
	name: string;
	look: Look;
}

export interface GlasspaneData {
	schema: number;
	enabled: boolean;
	look: Look;
	saved: SavedLook[];
	pages: PageRule[];
	readability: ReadabilityLevel;
	/** Ask to keep or revert after changes that can make the interface hard to use. */
	confirmRisky: boolean;
	/** Turn glass off while the system asks for reduced transparency. */
	respectSystem: boolean;
}

export interface DevicePrefs {
	performance: PerformanceLevel;
	/** Use the light level while running on battery. */
	saveBattery: boolean;
	/** Lets one machine opt out of native glass while sharing the same data.json. */
	allowNative: boolean;
}

export const SCHEMA_VERSION = 1;
export const MAX_SAVED_LOOKS = 50;
export const MAX_NAME_LENGTH = 60;
export const MAX_PAGE_RULES = 200;

export interface Range {
	min: number;
	max: number;
	step: number;
}

export const LIMITS = {
	opacity: { min: 0, max: 100, step: 1 },
	blur: { min: 0, max: 60, step: 1 },
	saturation: { min: 50, max: 200, step: 5 },
	highlight: { min: 0, max: 100, step: 5 },
	shadow: { min: 0, max: 100, step: 5 },
	dim: { min: 0, max: 90, step: 5 },
	wallpaperBlur: { min: 0, max: 60, step: 1 },
	angle: { min: 0, max: 360, step: 5 },
	gap: { min: 0, max: 24, step: 1 },
	corners: { min: 0, max: 200, step: 10 },
	outline: { min: 0, max: 3, step: 0.5 },
	textSize: { min: 10, max: 32, step: 1 },
	lineHeight: { min: 100, max: 240, step: 5 },
	lineWidth: { min: 400, max: 1600, step: 20 },
	refraction: { min: 0, max: 100, step: 5 },
	depth: { min: 0, max: 100, step: 5 },
	pageMargin: { min: 0, max: 80, step: 2 },
	pageRadius: { min: 0, max: 60, step: 2 },
	zoom: { min: 100, max: 400, step: 5 },
	focus: { min: 0, max: 100, step: 1 },
} as const satisfies Record<string, Range>;

function region(opacity: number, blur: number, enabled = true): RegionLook {
	return { enabled, opacity, blur, tint: { light: null, dark: null } };
}

function followTheme(): SchemeColors {
	return { accent: null, background: null, surface: null, text: null };
}

/** The style of a new page is crystal: whoever puts a wallpaper behind a note wants to see it. */
export function defaultPageGlass(): PageGlass {
	return {
		source: 'scene',
		scene: 'ribbons',
		image: '',
		zoom: 100,
		focusX: 50,
		focusY: 50,
		dark: null,
		fit: 'cover',
		fill: 'extend',
		fillColor: null,
		blur: 0,
		opacity: 12,
		tint: null,
		refraction: 100,
		highlight: 90,
		shadow: 65,
		depth: 75,
		adaptText: true,
		textColor: null,
		accentColor: null,
		textShadow: true,
		margin: 18,
		radius: 30,
		capsules: true,
		cards: true,
		sidebars: false,
	};
}

/** The first-run look: the app as its theme draws it. Glass over the whole window is a choice, since live blur costs power. */
export function defaultLook(): Look {
	return {
		glass: {
			mode: 'off',
			windowsMaterial: 'acrylic',
			macMaterial: 'under-window',
			saturation: 130,
			highlight: 30,
			shadow: 40,
			popouts: true,
		},
		wallpaper: {
			kind: 'builtin',
			builtin: 'aurora',
			gradient: { from: '#5b7cfa', via: '#a06bff', to: '#ff8fb1', angle: 135 },
			image: '',
			fit: 'cover',
			dim: 30,
			blur: 0,
		},
		regions: {
			ribbon: region(45, 24),
			sidebarLeft: region(55, 24),
			sidebarRight: region(55, 24),
			tabs: region(25, 0),
			editor: region(80, 24),
			statusBar: region(60, 16),
			menus: region(70, 20),
			palette: region(72, 28),
			dialogs: region(80, 28),
			settings: region(80, 28),
		},
		shape: { layout: 'theme', gap: 8, corners: 100, outline: 1, density: 'theme' },
		colors: { light: followTheme(), dark: followTheme() },
		type: { interfaceFont: '', textFont: '', monospaceFont: '', textSize: 0, lineHeight: 0, lineWidth: 0 },
		visibility: {
			ribbon: 'show',
			statusBar: 'show',
			viewHeader: 'show',
			navButtons: 'show',
			vaultProfile: 'show',
			tabActions: 'show',
			scrollbars: 'show',
		},
	};
}

export function defaultData(): GlasspaneData {
	return {
		schema: SCHEMA_VERSION,
		enabled: true,
		look: defaultLook(),
		saved: [],
		pages: [],
		readability: 'standard',
		confirmRisky: true,
		respectSystem: true,
	};
}

export function defaultDevicePrefs(): DevicePrefs {
	return { performance: 'full', saveBattery: true, allowNative: true };
}
