import type { PageGlass } from '../settings/model';
import { BLACK, WHITE, hexToRgb, mix, rgbToHex, type Rgb } from '../style/color';
import { bakeGlass, type BakeJob, type BakeResult, type CapsuleInk, type GlassFinish, type GlassPanel } from './bake';
import type { PictureSource, PictureStore } from './picture-store';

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
/** What the layout needs, and it has it before the first drawing. */
const LAYOUT_VARS = ['--gp-page-margin', '--gp-page-radius'] as const;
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
const DRAWN_CLASSES = [FIRM_CLASS, ADAPTED_CLASS, LIGHT_TEXT_CLASS, DEEP_CLASS, CROSSED_CLASS, OWN_ACCENT_CLASS] as const;
export const PAGE_VARS = [...LAYOUT_VARS, ...DRAWN_VARS, ...CAPSULE_VARS] as const;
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

/** Header parts that get a capsule each. */
const CAPSULES = ['.view-header-nav-buttons', '.view-header-title-container', '.view-actions'] as const;

/** A note that just opened gets its title a moment later, and the capsule around it has to fit. */
const FIRST_DRAW_MS = 50;
/** Wait this long after the last change before drawing at full sharpness. */
const SETTLE_MS = 180;
/** Changes that come faster than this are part of one drag. */
const DRAG_MS = 400;
/** How sharp a draft is, and how sharp on a computer that takes longer than this for one. What is dragged should follow the pointer, and the sharp version comes when it rests. */
const DRAFT_DENSITY = { usual: 0.5, slow: 0.36 } as const;
const SLOW_DRAFT_MS = 32;
/** A tab that stays in the background this long gives its pixels back. */
const RELEASE_AFTER_MS = 5000;
/** Beyond this the canvas costs more memory than its sharpness is worth. */
const MAX_PIXELS = 9_000_000;

/** The glass behind one open note: a canvas under the content, and a few classes for the layout. */
export class GlassPane {
	private readonly doc: Document;
	private readonly backdrop: HTMLElement;
	private readonly canvas: HTMLCanvasElement;
	private readonly observer: ResizeObserver;
	private look: PaneLook | null = null;
	/** What the canvas shows, apart from its density. */
	private drawnKey = '';
	private drawnDensity = 0;
	/** The picture could not be read, so another one stands in for it. */
	private incomplete = false;
	private known: Known | null = null;
	private lastChange = 0;
	/** One slow draft can have other reasons. Two in a row count. */
	private slowDrafts = 0;
	private timer: number | null = null;
	private draftFrame: number | null = null;
	private releaseTimer: number | null = null;
	private drawing = 0;
	/** Capsules that carry a class or a colour from the last drawing. */
	private readonly dressed = new Set<HTMLElement>();
	/** Number of the newest drawing. Older ones that still wait for a picture give way to it. */
	private latest = 0;
	private removed = false;

	constructor(
		readonly host: HTMLElement,
		private readonly pictures: PictureStore,
		private readonly onDrawn: (result: BakeResult) => void,
	) {
		this.doc = host.ownerDocument;
		this.backdrop = host.createDiv({ cls: 'gp-page-backdrop', attr: { 'aria-hidden': 'true' } });
		this.canvas = this.backdrop.createEl('canvas');
		host.classList.add(PAGE_CLASS);
		const view = this.doc.defaultView ?? window;
		// The observer belongs to the pane's own window, whose layout it reports.
		this.observer = new view.ResizeObserver(() => this.changed());
		// In device pixels, so that moving to a screen with another scale counts as a change.
		this.observer.observe(host, { box: 'device-pixel-content-box' });
		this.canvas.addEventListener('contextrestored', () => {
			this.drawnKey = '';
			this.changed();
		});
		for (const part of this.parts()) this.observer.observe(part);
	}

	/** False once the note was dragged to another window, which needs a new pane. */
	get isUsable(): boolean {
		return this.host.ownerDocument === this.doc && this.backdrop.parentElement === this.host;
	}

	update(look: PaneLook): void {
		if (JSON.stringify(look) === JSON.stringify(this.look)) return;
		this.look = look;
		const { glass } = look;
		this.host.setCssProps({ '--gp-page-margin': `${glass.margin}px`, '--gp-page-radius': `${glass.radius}px` });
		for (const [option, name] of Object.entries(OPTION_CLASSES)) this.host.classList.toggle(name, glass[option as keyof typeof OPTION_CLASSES]);
		this.changed();
	}

	remove(): void {
		this.removed = true;
		this.dropTimer();
		this.dropDraft();
		this.keepPixels();
		this.observer.disconnect();
		this.backdrop.remove();
		this.host.classList.remove(PAGE_CLASS, ...Object.values(OPTION_CLASSES));
		for (const name of LAYOUT_VARS) this.host.style.removeProperty(name);
		this.undress();
		// Frees the pixels now instead of whenever the element is collected.
		this.clearCanvas();
	}

	private clearCanvas(): void {
		this.canvas.width = 0;
		this.canvas.height = 0;
	}

	private dropTimer(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
	}

	private drawIn(delay: number): void {
		this.timer = window.setTimeout(() => {
			this.timer = null;
			void this.draw(false);
		}, delay);
	}

	private dropDraft(): void {
		if (this.draftFrame !== null) window.cancelAnimationFrame(this.draftFrame);
		this.draftFrame = null;
	}

	private keepPixels(): void {
		if (this.releaseTimer !== null) window.clearTimeout(this.releaseTimer);
		this.releaseTimer = null;
	}

	private releaseSoon(): void {
		this.releaseTimer ??= window.setTimeout(() => {
			this.releaseTimer = null;
			this.drawnKey = '';
			this.undress();
			this.clearCanvas();
		}, RELEASE_AFTER_MS);
	}

	/** Gives the page the colours that go with the drawing. They come and go together with it: text that suits the glass may not show at all on the plain background of the theme. */
	private wear(result: BakeResult, { glass, tone }: PaneLook): void {
		this.host.setCssProps(drawnColors(result, tone));
		const wanted = drawnClasses(result, tone, glass);
		for (const name of DRAWN_CLASSES) this.host.classList.toggle(name, wanted.includes(name));
		this.host.classList.add(READY_CLASS);
	}

	private undress(): void {
		this.host.classList.remove(READY_CLASS, ...DRAWN_CLASSES);
		for (const name of DRAWN_VARS) this.host.style.removeProperty(name);
		this.dress([], []);
	}

	/** Gives every capsule the ink that the drawing chose for it, and takes it from those that are capsules no longer. */
	private dress(capsules: readonly HTMLElement[], inks: readonly CapsuleInk[]): void {
		for (const capsule of this.dressed) {
			if (capsules.includes(capsule)) continue;
			capsule.classList.remove(TURNED_CLASS);
			for (const name of CAPSULE_VARS) capsule.style.removeProperty(name);
			this.dressed.delete(capsule);
		}
		capsules.forEach((capsule, index) => {
			const ink = inks[index];
			if (!ink) return;
			capsule.classList.toggle(TURNED_CLASS, ink.turned);
			// The title of a capsule has a shadow of its own strength, in the colour of its own glass.
			capsule.setCssProps({ '--gp-page-halo': translucent(ink.color, ink.halo), '--gp-page-turn': rgbToHex(ink.ink) });
			this.dressed.add(capsule);
		});
	}

	private parts(): HTMLElement[] {
		return ['.view-content', ...CAPSULES].flatMap((selector) => Array.from(this.host.querySelectorAll<HTMLElement>(selector)).slice(0, 1));
	}

	/** Draws a rough version at once while something is being dragged, and the sharp one when it rests. */
	private changed(): void {
		if (this.removed || !this.look) return;
		const now = performance.now();
		const isFirst = this.drawnKey === '';
		// A change while the button is down is the beginning of a drag. What a click does comes after it is released.
		const isHeld = activeDocument.documentElement.matches(':active');
		const dragging = !isFirst && (isHeld || now - this.lastChange < DRAG_MS);
		this.lastChange = now;
		// A page that opens while something slides into place still gets its glass at once. What changes after that is drawn like a drag.
		if (isFirst && this.timer !== null) return;
		this.dropTimer();
		if (!dragging) {
			this.drawIn(isFirst ? FIRST_DRAW_MS : 0);
			return;
		}
		this.drawIn(SETTLE_MS);
		// Not in this call: it can come from the observer, which must not touch what it measures.
		this.draftFrame ??= window.requestAnimationFrame(() => {
			this.draftFrame = null;
			void this.draw(true);
		});
	}

	private async draw(draft: boolean): Promise<void> {
		const { look } = this;
		if (!look || this.removed) return;
		if (!draft) this.dropDraft();
		const { width, height } = this.host.getBoundingClientRect();
		// Tabs in the background have no size. The observer reports back when they are shown.
		if (width < 1 || height < 1) {
			this.releaseSoon();
			return;
		}
		this.keepPixels();
		const view = this.doc.defaultView ?? window;
		const sharp = Math.min(view.devicePixelRatio, Math.sqrt(MAX_PIXELS / (width * height)));
		const density = draft ? sharp * DRAFT_DENSITY[this.slowDrafts < 2 ? 'usual' : 'slow'] : sharp;
		const { panels, capsules } = this.measure(look.glass);
		// Folded down to nothing, a page keeps its last picture and with it the colours that go with that.
		if (panels.length === 0) return;
		const key = JSON.stringify([look, width, height, panels]);
		// Drafts are dropped while an earlier drawing still loads its picture.
		if (draft && this.drawing > 0) return;
		const turn = ++this.latest;
		if (key === this.drawnKey && this.drawnDensity >= density && !this.incomplete) return;

		this.drawing += 1;
		try {
			const size = [Math.max(1, Math.round(width * density)), Math.max(1, Math.round(height * density))] as const;
			const wanted = await this.pictures.get(look.picture, ...size);
			const picture = wanted ?? (await this.pictures.get(look.fallback, ...size));
			if (!picture || this.removed || turn !== this.latest) return;
			const { glass, tone } = look;
			const started = performance.now();
			const subject = moodSubject(wanted ? look.picture : look.fallback, glass);
			const chosen = sidesSubject(glass);
			const result = bakeGlass(this.canvas, {
				picture,
				density,
				panels,
				rough: draft,
				...(draft ? recalled(this.known, subject, chosen) : {}),
				finish: {
					blur: glass.blur,
					veil: glass.opacity / 100,
					tint: glass.tint === null ? null : hexToRgb(glass.tint),
					highlight: glass.highlight / 100,
					shadow: glass.shadow / 100,
					depth: glass.depth / 100,
					halo: glass.textShadow ? HALO_COVER : null,
					adapt: glass.adaptText,
					own: { text: glass.textColor === null ? null : hexToRgb(glass.textColor), accent: glass.accentColor === null ? null : hexToRgb(glass.accentColor) },
					...tone,
					text: inkOf(look),
				},
			});
			if (!draft) this.known = { subject, chosen, mood: result.mood, sides: result.sides };
			else if (this.slowDrafts < 2) this.slowDrafts = performance.now() - started > SLOW_DRAFT_MS ? this.slowDrafts + 1 : 0;
			this.wear(result, look);
			this.dress(capsules, result.capsules);
			this.drawnKey = key;
			this.drawnDensity = density;
			this.incomplete = wanted === null;
			this.onDrawn(result);
		} catch (error) {
			console.error('Glasspane: the page glass could not be drawn', error);
		} finally {
			this.drawing -= 1;
		}
	}

	/** The glass follows the real layout, so themes may give the header any size they like. */
	private measure(glass: PageGlass): { panels: GlassPanel[]; capsules: HTMLElement[] } {
		const origin = this.host.getBoundingClientRect();
		const bezel = 14 + glass.refraction * 0.2;
		const thickness = glass.refraction * 0.66;
		const zoom = (glass.depth / 100) * DEEPEST_ZOOM;
		/** Null for what cannot be seen. That is also how other plugins and themes hide the header: they pull it up beyond the page, or fold it down to nothing around parts that keep their size. */
		const boxOf = (element: Element | null): Pick<GlassPanel, 'x' | 'y' | 'width' | 'height'> | null => {
			const box = element?.getBoundingClientRect();
			if (!box || box.width < 1 || box.height < 1 || box.bottom <= origin.y) return null;
			return { x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height };
		};
		const content = boxOf(this.host.querySelector('.view-content'));
		if (!content) return { panels: [], capsules: [] };
		const page = { radius: glass.radius, bezel, thickness, zoom: 1 + zoom, capsule: false };
		const header = boxOf(this.host.querySelector('.view-header'));
		if (!glass.capsules) {
			const top = header ? Math.min(header.y, content.y) : content.y;
			return { panels: [{ ...content, ...page, y: top, height: content.y + content.height - top }], capsules: [] };
		}
		const panels: GlassPanel[] = [{ ...content, ...page }];
		const capsules: HTMLElement[] = [];
		if (!header) return { panels, capsules };
		for (const selector of CAPSULES) {
			const element = this.host.querySelector<HTMLElement>(selector);
			const box = boxOf(element);
			if (!element || !box) continue;
			panels.push({ ...box, radius: box.height / 2, bezel: bezel * 0.5, thickness: thickness * 0.5, zoom: 1 + zoom * 0.5, capsule: true });
			capsules.push(element);
		}
		return { panels, capsules };
	}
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

/** The user's own colors and the wallpaper. Nothing that is dragged has a say in the sides, neither the place of the picture nor the strength or the tint of the veil, as long as the glass does not turn. */
export function sidesSubject({ source, scene, image, textColor, accentColor }: Pick<PageGlass, 'source' | 'scene' | 'image' | 'textColor' | 'accentColor'>): string {
	return JSON.stringify([source, source === 'scene' ? scene : image, textColor, accentColor]);
}

/** What is known, as long as it is about the same thing. */
export function recalled(known: Known | null, subject: string, chosen: string): Pick<Known, 'mood' | 'sides'> {
	return { mood: known?.subject === subject ? known.mood : null, sides: known?.chosen === chosen ? known.sides : null };
}

/** The colours of a drawing as styles.css wants them. */
export function drawnColors({ color, halo, haloLarge, haloLink, accentShade, plate, text, heading, link }: BakeResult, tone: Pick<PageTone, 'text' | 'background'>): Record<(typeof DRAWN_VARS)[number], string> {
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
	};
	return DRAWN_CLASSES.filter((name) => classes[name]);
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
