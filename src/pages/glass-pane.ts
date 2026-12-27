import type { PageGlass } from '../settings/model';
import { BLACK, WHITE, hexToRgb, mix, rgbToHex, type Rgb } from '../style/color';
import type { BakeJob, BakeResult, Behind, CapsuleInk, Dress, GlassFinish, GlassPanel } from './bake';
import type { Box, Size } from './framing';
import type { PictureSource } from './picture-store';
import { keepRecent } from './recent';
import { edgesOf, fits, type Original } from './refit';

/** What the page around the glass looks like. */
export interface PageTone {
	dark: boolean;
	text: Rgb;
	background: Rgb;
	/** Contrast that text has to reach, 0 for none. */
	ratio: number;
	/** The same for icons and checkboxes. */
	marks: number;
	/** Share of the wallpaper on which text may fall short of that by a third. */
	spared: number;
}

export interface PaneLook {
	glass: PageGlass;
	tone: PageTone;
	picture: PictureSource;
	/** Shown when the picture cannot be read. */
	fallback: PictureSource;
}

/** The names that styles.css knows. */
export const PAGE_CLASS = 'gp-page';
export const READY_CLASS = 'gp-page-ready';
export const OPTION_CLASSES = { capsules: 'gp-page-capsules', cards: 'gp-page-cards', textShadow: 'gp-page-halo' } as const;
/** What stands on a capsule. */
export const CAPSULE_CLASS = 'gp-page-capsule';
/** The wallpaper of a page fills the window, on the element that holds everything in it. */
export const WINDOW_CLASS = 'gp-page-window';
/** A part of the window with glass that is no note, such as a sidebar or the bar of tabs. */
export const PART_CLASS = 'gp-page-part';
/** What a sidebar shows. It has the colours of a page, and lies on the glass of the sidebar. */
export const SIDE_CLASS = 'gp-page-side';
/** A note that lies on the glass of its window and has none of its own. */
export const SHARED_CLASS = 'gp-page-shared';
/** A capsule that shows the other ink. */
export const TURNED_CLASS = 'gp-page-turned';
/** The colours of the text come from the wallpaper. */
export const ADAPTED_CLASS = 'gp-page-adapted';
/** Light text, which is not always what the theme has. */
export const LIGHT_TEXT_CLASS = 'gp-page-light-text';
/** The glass is deep, as it is for a dark wallpaper, whatever color the user has chosen for the text. */
export const DEEP_CLASS = 'gp-page-deep';
/** The text is light in a light theme, or dark in a dark one. */
export const CROSSED_CLASS = 'gp-page-crossed';
/** The shadow of the text has all sixteen layers. */
export const FIRM_CLASS = 'gp-page-firm';
/** Headings and links have a colour of the user's own, and with it a shadow of their own. */
export const OWN_ACCENT_CLASS = 'gp-page-own-accent';
/** The text has a colour of the user's own. */
export const OWN_TEXT_CLASS = 'gp-page-own-text';
/** On the canvas of a part that is not on the screen at the moment. */
export const AWAY_CLASS = 'gp-page-away';
/** What the layout needs, and it has it before the first drawing. */
export const LAYOUT_VARS = ['--gp-page-margin', '--gp-page-radius'] as const;
/** What the drawing finds out. Without it a page has the theme's text on the theme's background. */
const DRAWN_VARS = [
	'--gp-page-text',
	'--gp-page-heading',
	'--gp-page-link',
	'--gp-page-paper',
	'--gp-page-accent-paper',
	'--gp-page-theme-text',
	'--gp-page-theme-paper',
	'--gp-page-halo',
	'--gp-page-halo-more',
	'--gp-page-halo-large',
	'--gp-page-halo-large-more',
	'--gp-page-halo-link',
	'--gp-page-halo-link-more',
	'--gp-page-plate',
] as const;
/** What a capsule has for itself: the shadow of its title, and the ink of one that has turned. */
const CAPSULE_VARS = ['--gp-page-halo', '--gp-page-turn'] as const;
/** Where the canvas of a part of the window lies. */
const PLACE_VARS = ['--gp-page-x', '--gp-page-y', '--gp-page-width', '--gp-page-height'] as const;
const DRAWN_CLASSES = [FIRM_CLASS, ADAPTED_CLASS, LIGHT_TEXT_CLASS, DEEP_CLASS, CROSSED_CLASS, OWN_ACCENT_CLASS, OWN_TEXT_CLASS] as const;
export const PAGE_VARS = [...LAYOUT_VARS, ...DRAWN_VARS, ...CAPSULE_VARS, ...PLACE_VARS] as const;
/**
 * How far the theme's text moves towards white in a dark theme, and towards black
 * in a light one, where it has a shadow. Text on a picture reads by its distance
 * from the shadow around it, so every step of this is shadow that the letters need
 * not carry. The hue of the theme's text stays.
 */
const INK_PUSH = { dark: 0.5, light: 0.65 } as const;
/**
 * Share of the picture that the text shadow in styles.css hides beside a letter:
 * with its first eight layers at full strength, and with all sixteen. Measured one
 * CSS pixel away from the letters, where three quarters of the pixels are covered
 * by this much or more. Eight layers: 0.66 for 12px text, 0.69 for 15px. Sixteen:
 * 0.90 and 0.93. Light weights reach 0.60 and 0.83. Headings, from 20px at a weight
 * of 600 up to 32px at 700: 0.78 to 0.84, and 0.95 to 1. All at screen scales of 1,
 * 1.25 and 2.
 */
export const HALO_COVER = { text: [0.65, 0.88], heading: [0.78, 0.95] } as const satisfies GlassFinish['halo'];
/** How much larger the wallpaper looks through the main panel at full depth. */
const DEEPEST_ZOOM = 0.05;
/** A pane that stays out of sight this long gives its pixels back. */
const RELEASE_AFTER_MS = 5000;
/** Pieces of picture whose colours a pane remembers: that of a draft, and that of the sharp version. */
const KEPT_VIEWS = 2;

/** Where a pane lies on the wallpaper, and what glass there is on it, all in CSS px from the corner of the wallpaper. */
export interface PaneLayout {
	area: Box;
	/** The part of that which nothing covers, if it is not all of it. */
	open?: Box;
	panels: GlassPanel[];
	/** What stands on each of the small panels, in their order. */
	capsules: HTMLElement[][];
}

/** A large panel, for a page or for a sidebar. */
export function panelOn(box: Box, { refraction, depth }: PageGlass, radius: number): GlassPanel {
	return { ...box, radius, bezel: 14 + refraction * 0.2, thickness: refraction * 0.66, zoom: 1 + (depth / 100) * DEEPEST_ZOOM, capsule: false };
}

/** A small one, round at both ends. Its glass is half as thick. */
export function capsuleOn(box: Box, glass: PageGlass): GlassPanel {
	const { bezel, thickness, zoom } = panelOn(box, glass, 0);
	return { ...box, radius: Math.min(box.width, box.height) / 2, bezel: bezel * 0.5, thickness: thickness * 0.5, zoom: 1 + (zoom - 1) * 0.5, capsule: true };
}

/** The corner from which places are counted. */
export type Origin = Pick<Box, 'x' | 'y'>;

/** Who has dressed an element last. The app moves buttons and notes from one part of the window to another. */
const dressers = new WeakMap<HTMLElement, GlassPane>();

/** How a canvas was last drawn pixel by pixel. */
interface Worked {
	density: number;
	/** The panels on it, seen from its corner. */
	panels: readonly GlassPanel[];
	/** All that it depends on apart from where things lie. */
	style: string;
	/** The edges of that picture, from the moment that the canvas shows glass which was fitted to another place. */
	copy: HTMLCanvasElement | null;
}

/** One part of the window with glass behind it: a canvas, and a few classes and colours for what lies on the glass. What is drawn there, and when, is up to a `GlassPicture`. */
export abstract class GlassPane {
	/** What the canvas shows, apart from its density. */
	drawnKey = '';
	drawnDensity = 0;
	/** What the last drawing came to, for as long as the canvas shows it. */
	last: BakeResult | null = null;
	/** The colours of that are on. */
	isWorn = false;
	/** What the last finished drawing has found out, all of it, and the look that it is about. */
	settled: (Known & { look: PaneLook; dress: Dress }) | null = null;
	/** Called when the canvas has lost its content. */
	onLost: (() => void) | null = null;
	/** Called by a pane that can be pushed around, when it lies elsewhere than it was measured. Nobody else would notice, because its size stays the same. */
	onMoved: (() => void) | null = null;
	/** It lies over the others and hides nothing but what its glass covers. They need not be drawn again when it gets wider. */
	readonly floats: boolean = false;
	/** The user can push it around. Then it is fitted to every step of the way, however little it is: to draw it takes a few frames, which is nothing for a bar that gets another word, and too much for one that follows the pointer. */
	readonly slides: boolean = false;
	/** The pane whose colours it shares. */
	readonly under: GlassPane | null = null;
	/** It is a page. What lies around the first one goes along with it. */
	readonly leads: boolean = false;

	/** The classes that go with the last drawing. */
	protected drawn: readonly string[] = [];
	/** What stands on each capsule. */
	private onCapsules: readonly (readonly HTMLElement[])[] = [];
	/** Its capsules do without the colour that the user has chosen, because others beside them have to. */
	private isPlain = false;
	/** Capsules that carry a class or a colour from the last drawing. */
	private readonly dressed = new Set<HTMLElement>();
	/** What drawings have seen behind the glass, for each piece of picture. */
	private readonly views = new Map<string, Map<string, Behind>>();
	private worked: Worked | null = null;
	private releaseTimer: number | null = null;

	constructor(
		readonly host: HTMLElement,
		readonly canvas: HTMLCanvasElement,
	) {
		canvas.addEventListener('contextrestored', () => this.onLost?.());
	}

	/** False once it can no longer be drawn, for example because its host was moved to another window. */
	get isUsable(): boolean {
		return this.host.isConnected && this.canvas.isConnected;
	}

	/** The canvas shows glass that was fitted to its place from an older picture. That will do while something moves, and the next real drawing puts it right. */
	get isRefitted(): boolean {
		return Boolean(this.worked?.copy);
	}

	/** Called when the canvas has been drawn pixel by pixel: how sharp, with which panels, seen from its corner, and what else it depends on. */
	keep(density: number, panels: readonly GlassPanel[], style: string): void {
		this.forget();
		this.worked = { density, panels, style, copy: null };
	}

	/** Whether the glass of these panels, which depends on `style`, can be made from the last picture that was drawn pixel by pixel, on a canvas with `density` pixels to one of CSS. */
	fitsTo(style: string, panels: readonly GlassPanel[], density: number): boolean {
		return this.worked?.style === style && fits(this.worked.panels, panels, this.worked.density, density);
	}

	/** That picture. It is copied the first time, so this has to be asked before the canvas gets anything else. */
	original(): Original | null {
		const { worked, canvas } = this;
		if (!worked) return null;
		worked.copy ??= edgesOf(canvas, worked.density, worked.panels);
		return worked.copy && { picture: worked.copy, density: worked.density, panels: worked.panels };
	}

	/** Forgets how the canvas was drawn, as after it has lost what it showed. */
	forget(): void {
		const copy = this.worked?.copy;
		// Frees the pixels now instead of whenever the element is collected.
		if (copy) [copy.width, copy.height] = [0, 0];
		this.worked = null;
	}

	/** What the layout needs, also before the first drawing. */
	abstract prepare(glass: PageGlass): void;

	/** Everything whose size has a say in where the glass lies. */
	abstract watched(): Element[];

	/** The glass follows the real layout, so themes may give everything any size they like. Null for a pane that cannot be seen. `whole` is the size of the wallpaper. */
	abstract measure(glass: PageGlass, origin: Origin, whole: Size): PaneLayout | null;

	/** Gives the pane the colours that go with the drawing. They come and go together with it: text that suits the glass may not show at all on the plain background of the theme. */
	wear(result: BakeResult, look: PaneLook, layout: PaneLayout): void {
		this.last = result;
		this.isWorn = true;
		this.color(result, look, layout);
		this.onCapsules = layout.capsules;
		this.ink(result);
	}

	/**
	 * Moves the canvas to where the glass lies now, and has what stands on the capsules follow. For glass that has only
	 * been fitted to another place: its colours are those that `wear` has put on, and to put them on again in every frame
	 * of a drag would take longer than the drawing.
	 */
	move(layout: PaneLayout): void {
		this.hang(layout.area);
		const isSame = layout.capsules.length === this.onCapsules.length && layout.capsules.every((standing, index) => standing.length === this.onCapsules[index]?.length && standing.every((element, place) => element === this.onCapsules[index]?.[place]));
		if (isSame || !this.last) return;
		this.onCapsules = layout.capsules;
		this.ink(this.last);
	}

	/** Puts the canvas where it belongs, seen from the corner of what it lies in. Nothing to do for one that fills that. */
	protected hang(_area: Box): void {}

	/** Whether its capsules have to do without the colour that the user has chosen. Their glass is the same either way. */
	goPlain(isPlain: boolean): void {
		if (isPlain === this.isPlain) return;
		this.isPlain = isPlain;
		if (this.isWorn && this.last) this.ink(this.last);
	}

	private ink({ capsules, plain }: BakeResult): void {
		this.dress(this.onCapsules, (this.isPlain && plain) || capsules);
	}

	undress(): void {
		this.isWorn = false;
		this.bleach();
		this.dress([], []);
	}

	/** What drawings of this piece of picture have seen behind the glass. A draft and the sharp version have one each. */
	viewsOf(piece: string): Map<string, Behind> {
		const known = this.views.get(piece) ?? new Map<string, Behind>();
		keepRecent(this.views, piece, known, KEPT_VIEWS);
		return known;
	}

	protected color(result: BakeResult, { glass, tone }: PaneLook, _layout: PaneLayout): void {
		this.drawn = [READY_CLASS, ...drawnClasses(result, tone, glass)];
		this.host.setCssProps(drawnColors(result, tone));
		for (const name of DRAWN_CLASSES) this.host.classList.toggle(name, this.drawn.includes(name));
		this.host.classList.add(READY_CLASS);
	}

	protected bleach(): void {
		this.drawn = [];
		this.host.classList.remove(READY_CLASS, ...DRAWN_CLASSES);
		for (const name of DRAWN_VARS) this.host.style.removeProperty(name);
	}

	remove(): void {
		this.keepPixels();
		this.undress();
		// Frees the pixels now instead of whenever the element is collected.
		this.clearCanvas();
	}

	keepPixels(): void {
		if (this.releaseTimer !== null) window.clearTimeout(this.releaseTimer);
		this.releaseTimer = null;
	}

	releaseSoon(): void {
		this.releaseTimer ??= window.setTimeout(() => {
			this.releaseTimer = null;
			this.undress();
			this.clearCanvas();
		}, RELEASE_AFTER_MS);
	}

	private clearCanvas(): void {
		this.drawnKey = '';
		this.last = null;
		this.forget();
		this.views.clear();
		this.canvas.width = 0;
		this.canvas.height = 0;
	}

	/** Gives every capsule the ink that the drawing chose for it, and takes it from those that are capsules no longer. */
	private dress(capsules: readonly (readonly HTMLElement[])[], inks: readonly CapsuleInk[]): void {
		const standing = new Set(capsules.flat());
		for (const element of this.dressed) {
			if (standing.has(element)) continue;
			this.dressed.delete(element);
			// A button that has gone to another bar, because a sidebar has closed, has got the ink of that by now.
			if (dressers.get(element) !== this) continue;
			dressers.delete(element);
			element.classList.remove(CAPSULE_CLASS, TURNED_CLASS);
			for (const name of CAPSULE_VARS) element.style.removeProperty(name);
		}
		capsules.forEach((elements, index) => {
			const ink = inks[index];
			if (!ink) return;
			for (const element of elements) {
				element.classList.add(CAPSULE_CLASS);
				element.classList.toggle(TURNED_CLASS, ink.turned);
				// What stands on a capsule has a shadow of its own strength, in the colour of its own glass.
				element.setCssProps({ '--gp-page-halo': translucent(ink.color, ink.halo), '--gp-page-turn': rgbToHex(ink.ink) });
				this.dressed.add(element);
				dressers.set(element, this);
			}
		});
	}

	/** Whether all that stands on the capsules has its ink from here. Another note has a title and buttons of its own, even if they lie in the very same places. */
	hasDressed({ capsules }: PaneLayout): boolean {
		return capsules.flat().every((element) => dressers.get(element) === this);
	}
}

/** The place of a canvas, as styles.css wants it. */
export function placeOf({ x, y, width, height }: Box): Record<(typeof PLACE_VARS)[number], string> {
	return { '--gp-page-x': `${x}px`, '--gp-page-y': `${y}px`, '--gp-page-width': `${width}px`, '--gp-page-height': `${height}px` };
}

/** The box of an element, or null for one that cannot be seen. That is also how other plugins and themes hide the header of a note: they pull it up beyond the page, or fold it down to nothing around parts that keep their size. */
export function boxOf(element: Element | null, origin: Origin): Box | null {
	const box = element?.getBoundingClientRect();
	if (!box || box.width < 1 || box.height < 1 || box.bottom <= origin.y) return null;
	return { x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height };
}

/** What the last finished drawing found out about its picture, for the drafts that follow. */
export interface Known extends Required<Pick<BakeJob, 'mood' | 'sides'>> {
	/** What the mood is about, */
	subject: string;
	/** and what the sides are about. */
	chosen: string;
}

/** All that the mood of a page depends on. With a tint the strength of the veil has a say in whether text is light or dark. */
export function moodSubject(picture: PictureSource, { tint, opacity }: Pick<PageGlass, 'tint' | 'opacity'>): string {
	return JSON.stringify([picture, tint, tint === null ? null : opacity]);
}

/** The user's own colors, whether they are used exactly, and the wallpaper. Nothing that is dragged has a say in the sides, neither the place of the picture nor the strength or the tint of the veil, as long as the glass does not turn. */
export function sidesSubject({ source, scene, image, adaptText, textColor, accentColor }: Pick<PageGlass, 'source' | 'scene' | 'image' | 'adaptText' | 'textColor' | 'accentColor'>): string {
	return JSON.stringify([source, source === 'scene' ? scene : image, adaptText, textColor, accentColor]);
}

/** What is known, as long as it is about the same thing. */
export function recalled(known: Known | null, subject: string, chosen: string): Pick<Known, 'mood' | 'sides'> {
	return { mood: known?.subject === subject ? known.mood : null, sides: known?.chosen === chosen ? known.sides : null };
}

/** The colours of a drawing as styles.css wants them. */
export function drawnColors({ color, halo, haloLarge, haloLink, accentShade, plate, text, heading, link }: Omit<BakeResult, 'dress'>, tone: Pick<PageTone, 'text' | 'background'>): Record<(typeof DRAWN_VARS)[number], string> {
	return {
		'--gp-page-text': rgbToHex(text),
		'--gp-page-heading': rgbToHex(heading),
		'--gp-page-link': rgbToHex(link),
		'--gp-page-paper': rgbToHex(color),
		// What lies on the accent, such as the tick in a box.
		'--gp-page-accent-paper': rgbToHex(accentShade),
		'--gp-page-theme-text': rgbToHex(tone.text),
		'--gp-page-theme-paper': rgbToHex(tone.background),
		// No more strength than this picture asks for.
		'--gp-page-halo': translucent(color, Math.min(1, halo)),
		'--gp-page-halo-more': translucent(color, Math.max(0, halo - 1)),
		'--gp-page-halo-large': translucent(accentShade, Math.min(1, haloLarge)),
		'--gp-page-halo-large-more': translucent(accentShade, Math.max(0, haloLarge - 1)),
		'--gp-page-halo-link': translucent(accentShade, Math.min(1, haloLink)),
		'--gp-page-halo-link-more': translucent(accentShade, Math.max(0, haloLink - 1)),
		'--gp-page-plate': translucent(color, plate),
	};
}

/** And what it has to know besides. */
export function drawnClasses(
	{ dark, deep, halo, haloLarge, haloLink }: Pick<BakeResult, 'dark' | 'deep' | 'halo' | 'haloLarge' | 'haloLink'>,
	tone: Pick<PageTone, 'dark'>,
	{ adaptText, textColor, accentColor }: Pick<PageGlass, 'adaptText' | 'textColor' | 'accentColor'>,
): string[] {
	const classes: Record<(typeof DRAWN_CLASSES)[number], boolean> = {
		// The second eight layers cost time while the page scrolls, so they are there only for a wallpaper that needs them.
		[FIRM_CLASS]: Math.max(halo, haloLarge, haloLink) > 1,
		[ADAPTED_CLASS]: adaptText || textColor !== null || accentColor !== null,
		[LIGHT_TEXT_CLASS]: dark,
		[DEEP_CLASS]: deep,
		[CROSSED_CLASS]: dark !== tone.dark,
		[OWN_ACCENT_CLASS]: accentColor !== null,
		[OWN_TEXT_CLASS]: textColor !== null,
	};
	return DRAWN_CLASSES.filter((name) => classes[name]);
}

/** The look of a pane as the drawing wants it. */
export function finishOf(look: PaneLook): GlassFinish {
	const { glass, tone } = look;
	const own = (color: string | null): Rgb | null => (color === null ? null : hexToRgb(color));
	return {
		blur: glass.blur,
		veil: glass.opacity / 100,
		tint: own(glass.tint),
		highlight: glass.highlight / 100,
		shadow: glass.shadow / 100,
		depth: glass.depth / 100,
		halo: glass.textShadow ? HALO_COVER : null,
		adapt: glass.adaptText,
		own: { text: own(glass.textColor), accent: own(glass.accentColor), exact: !glass.adaptText },
		...tone,
		text: inkOf(look),
	};
}

/** The theme's colour of text, or a stronger one where text carries a shadow. */
function inkOf({ glass, tone }: PaneLook): Rgb {
	if (!glass.textShadow) return tone.text;
	return mix(tone.dark ? WHITE : BLACK, tone.text, INK_PUSH[tone.dark ? 'dark' : 'light']);
}

/** A colour as CSS, with the given share of opacity. */
function translucent({ r, g, b }: Rgb, share: number): string {
	return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${Math.round(share * 100)}%)`;
}
