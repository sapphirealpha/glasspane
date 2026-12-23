import { bakeGlass, sheet, shadowReach, type BakeResult, type GlassPanel } from './bake';
import type { Box, Size } from './framing';
import { finishOf, moodSubject, recalled, sidesSubject, type GlassPane, type PaneLayout, type PaneLook } from './glass-pane';
import type { Lead } from './palette';
import type { PictureStore } from './picture-store';

/** A note that just opened gets its title a moment later, and the capsule around it has to fit. */
const FIRST_DRAW_MS = 50;
/** Wait this long after the last change before drawing at full sharpness. */
const SETTLE_MS = 180;
/** Changes that come faster than this are part of one drag. */
const DRAG_MS = 400;
/** How sharp a draft is, and how sharp on a computer that takes longer than this for one. What is dragged should follow the pointer, and the sharp version comes when it rests. */
const DRAFT_DENSITY = { usual: 0.5, slow: 0.36 } as const;
const SLOW_DRAFT_MS = 32;
/** Beyond this the canvas costs more memory than its sharpness is worth. */
const MAX_PIXELS = 9_000_000;
/** A picture that is at hand comes back sooner than anything can move. */
const STILL_MS = 1;
/** So few pixels are drawn so quickly that a draft of them would be of no use. */
const LITTLE = 150_000;

/** A wallpaper in canvas pixels. */
export interface Wallpaper {
	sheet: HTMLCanvasElement;
	/** The picture could not be read, so another one stands in for it. */
	isStandIn: boolean;
}

export interface Laid {
	pane: GlassPane;
	layout: PaneLayout;
	/** Panels of the other panes whose shadow reaches into this one. */
	beside: readonly GlassPanel[];
}

/**
 * One wallpaper with glass on it, and the panes that show it: a note alone, or a whole window. It draws a
 * pane when something about it has changed. The first pane leads: the others have its hues.
 */
export class GlassPicture {
	protected look: PaneLook | null = null;
	protected removed = false;
	private panes: readonly GlassPane[] = [];
	private readonly doc: Document;
	private readonly observer: ResizeObserver;
	/** What is watched, and how large it was when it was last heard of. */
	private readonly observed = new Map<Element, string | null>();
	private incomplete = false;
	private lastChange = 0;
	/** One slow draft can have other reasons. Two in a row count. */
	private slowDrafts = 0;
	private timer: number | null = null;
	private draftFrame: number | null = null;
	private loading = 0;
	/** Number of the newest drawing. Older ones that still wait for a picture give way to it. */
	private latest = 0;

	constructor(
		/** The element that the wallpaper fills. */
		readonly frame: HTMLElement,
		protected readonly pictures: PictureStore,
		private readonly onDrawn: (pane: GlassPane, result: BakeResult) => void,
	) {
		this.doc = frame.ownerDocument;
		// The observer belongs to the window of the frame, whose layout it reports.
		this.observer = new this.view.ResizeObserver((entries) => {
			if (this.isNews(entries)) this.changed(true);
		});
	}

	/** An observer reports everything once when it begins, which is no change. */
	private isNews(entries: readonly ResizeObserverEntry[]): boolean {
		let isNews = false;
		for (const { target, contentRect, devicePixelContentBoxSize } of entries) {
			const size = [contentRect.width, contentRect.height, devicePixelContentBoxSize[0]?.inlineSize].join();
			const before = this.observed.get(target);
			if (before && before !== size) isNews = true;
			if (before !== undefined) this.observed.set(target, size);
		}
		return isNews;
	}

	private get view(): Window & typeof globalThis {
		return this.doc.defaultView ?? window;
	}

	/** Cheap when nothing changed. */
	show(look: PaneLook, panes: readonly GlassPane[]): void {
		const isSameLook = JSON.stringify(look) === JSON.stringify(this.look);
		const isSame = isSameLook && panes.length === this.panes.length && panes.every((pane, index) => pane === this.panes[index]);
		for (const pane of panes) {
			if (!isSameLook || !this.panes.includes(pane)) pane.prepare(look.glass);
			pane.onLost = () => {
				pane.drawnKey = '';
				this.changed();
			};
		}
		if (!isSameLook) this.look = look;
		this.panes = panes;
		const hasMore = this.watch();
		if (!isSame || hasMore) this.changed();
	}

	/** Lets go of the panes, which keep what they show until someone else draws them or takes them away. */
	remove(): void {
		this.removed = true;
		this.dropTimer();
		this.dropDraft();
		this.observer.disconnect();
		this.observed.clear();
	}

	/** Returns whether there is anything new to watch. */
	private watch(): boolean {
		const wanted = new Set<Element>([this.frame, ...this.panes.flatMap((pane) => pane.watched())]);
		for (const element of this.observed.keys()) {
			if (wanted.has(element)) continue;
			this.observer.unobserve(element);
			this.observed.delete(element);
		}
		let hasMore = false;
		for (const element of wanted) {
			if (this.observed.has(element)) continue;
			// The frame in device pixels, so that moving to a screen with another scale counts as a change.
			this.observer.observe(element, element === this.frame ? { box: 'device-pixel-content-box' } : {});
			this.observed.set(element, null);
			hasMore = true;
		}
		return hasMore;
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

	/**
	 * Draws a rough version at once while something is being dragged, and the sharp one when it rests.
	 * A whole window takes its time, and when it makes room for a sidebar, one change follows another.
	 * So there the rough version comes first whenever something has another size.
	 */
	private changed(isLayout = false): void {
		if (this.removed || !this.look) return;
		const now = performance.now();
		const isFirst = this.panes.every((pane) => pane.drawnKey === '');
		// A change while the button is down is the beginning of a drag. What a click does comes after it is released.
		const isHeld = activeDocument.documentElement.matches(':active');
		const dragging = !isFirst && (isHeld || now - this.lastChange < DRAG_MS || (isLayout && this.panes.length > 1));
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
		const { width, height } = this.frame.getBoundingClientRect();
		// Tabs in the background have no size. The observer reports back when they are shown.
		if (width < 1 || height < 1) {
			for (const pane of this.panes) pane.releaseSoon();
			return;
		}
		const sharp = Math.min(this.view.devicePixelRatio, Math.sqrt(MAX_PIXELS / (width * height)));
		const before = this.layOut(look);
		const due = before.filter((laid) => this.isDue(laid, look, sharp));
		if (due.length === 0) return;
		const isRough = draft && due.reduce((sum, { layout: { area } }) => sum + area.width * area.height, 0) * sharp ** 2 > LITTLE;
		const density = isRough ? sharp * DRAFT_DENSITY[this.slowDrafts < 2 ? 'usual' : 'slow'] : sharp;
		if (!due.some((laid) => this.isDue(laid, look, density))) return;
		// Drafts are dropped while an earlier drawing still loads its picture.
		if (draft && this.loading > 0) return;
		const turn = ++this.latest;
		const isOver = (): boolean => this.removed || turn !== this.latest;

		try {
			this.loading += 1;
			const size = { width: Math.max(1, Math.round(width * density)), height: Math.max(1, Math.round(height * density)) };
			const asked = performance.now();
			const wallpaper = await this.wallpaper(look, size).finally(() => (this.loading -= 1));
			if (!wallpaper || isOver()) return;
			const started = performance.now();
			const isMended = this.incomplete;
			this.incomplete = wallpaper.isStandIn;
			// Measured again if loading took time, or if the page makes room for the glass only now. Asking for the
			// layout twice in every step of a drag would take as long as the drawing.
			const isMoved = this.begin(look, wallpaper, density) || started - asked > STILL_MS;
			const later: Laid[] = [];
			const now = isMoved ? this.layOut(look) : before;
			this.surround(look, now);
			for (const laid of now) {
				// What only gets sharper can wait for its turn.
				if (!isMended && !isRough && laid.pane.drawnDensity > 0 && laid.pane.drawnKey === this.keyOf(laid, look)) later.push(laid);
				else if (isMended || this.isDue(laid, look, density)) this.drawPane(laid, look, wallpaper, density, isRough);
			}
			if (isRough && this.slowDrafts < 2) this.slowDrafts = performance.now() - started > SLOW_DRAFT_MS ? this.slowDrafts + 1 : 0;
			for (const laid of later) {
				if (!this.isDue(laid, look, density)) continue;
				// Between two of them the window gets the time to answer.
				await new Promise((resolve) => window.setTimeout(resolve));
				if (isOver()) return;
				this.drawPane(laid, look, wallpaper, density, isRough);
			}
		} catch (error) {
			console.error('Glasspane: the page glass could not be drawn', error);
		}
	}

	/** The wallpaper as large as the frame. Null when even the one that stands in for it cannot be drawn. */
	protected async wallpaper({ picture, fallback }: PaneLook, { width, height }: Size): Promise<Wallpaper | null> {
		const wanted = await this.pictures.get(picture, width, height);
		const drawn = wanted ?? (await this.pictures.get(fallback, width, height));
		return drawn && { sheet: drawn, isStandIn: wanted === null };
	}

	/** Called right before the panes are drawn, in the same go. Returns whether anything has moved for that. */
	protected begin(_look: PaneLook, _wallpaper: Wallpaper, _density: number): boolean {
		return false;
	}

	/** For what lies between the panes. */
	protected surround(_look: PaneLook, _all: readonly Laid[]): void {}

	private layOut({ glass }: PaneLook): Laid[] {
		const origin = this.frame.getBoundingClientRect();
		const seen: { pane: GlassPane; layout: PaneLayout }[] = [];
		for (const pane of this.panes) {
			const layout = pane.measure(glass, origin);
			if (!layout) pane.releaseSoon();
			// Folded down to nothing, a page keeps its last picture and with it the colours that go with that.
			else if (layout.panels.length > 0) seen.push({ pane, layout });
			if (layout) pane.keepPixels();
		}
		const finish = { shadow: glass.shadow / 100, depth: glass.depth / 100 };
		return seen.map(({ pane, layout }) => ({
			pane,
			layout,
			beside: seen.flatMap((other) => (other.pane === pane || other.pane.floats ? [] : other.layout.panels.filter((panel) => touches(panel, layout.area, shadowReach(panel, finish))))),
		}));
	}

	/** What the first pane has found out, for the others. */
	private leadFor(pane: GlassPane): Lead | null {
		const [first] = this.panes;
		return first && first !== pane ? first.lead : null;
	}

	private keyOf({ pane, layout: { area, panels }, beside }: Laid, look: PaneLook): string {
		return JSON.stringify([look, area, panels, beside, this.leadFor(pane)]);
	}

	private isDue(laid: Laid, look: PaneLook, density: number): boolean {
		const { pane } = laid;
		return this.incomplete || pane.drawnDensity < density || pane.drawnKey !== this.keyOf(laid, look);
	}

	private drawPane(laid: Laid, look: PaneLook, { sheet: whole, isStandIn }: Wallpaper, density: number, draft: boolean): void {
		const { pane, layout, beside } = laid;
		const { x, y, width, height } = layout.area;
		// In whole pixels, or the wallpaper would lose its sharpness and not meet that of the next pane.
		const [left, top] = [Math.round(x * density), Math.round(y * density)];
		const [across, down] = [Math.max(1, Math.round((x + width) * density) - left), Math.max(1, Math.round((y + height) * density) - top)];
		const own = <T extends Box>(panels: readonly T[]): T[] => panels.map((panel) => ({ ...panel, x: panel.x - left / density, y: panel.y - top / density }));
		const subject = moodSubject(isStandIn ? look.fallback : look.picture, look.glass);
		const chosen = sidesSubject(look.glass);
		const result = bakeGlass(pane.canvas, {
			picture: cut(whole, { x: left, y: top, width: across, height: down }),
			density,
			panels: own(layout.panels),
			beside: own(beside),
			lead: this.leadFor(pane),
			rough: draft,
			...(draft ? recalled(pane.known, subject, chosen) : {}),
			dress: draft && pane.settled?.look === look ? pane.settled.dress : null,
			finish: finishOf(look),
		});
		if (!draft) {
			pane.known = { subject, chosen, mood: result.mood, sides: result.sides };
			pane.settled = { look, dress: result.dress };
		}
		pane.wear(result, look, layout);
		pane.drawnKey = this.keyOf(laid, look);
		pane.drawnDensity = density;
		this.onDrawn(pane, result);
	}
}

/** Whether a box comes within `reach` of another. */
function touches(box: Box, area: Box, reach: number): boolean {
	return box.x - reach < area.x + area.width && box.x + box.width + reach > area.x && box.y - reach < area.y + area.height && box.y + box.height + reach > area.y;
}

/** A piece of a wallpaper, or all of it where that is what was asked for. */
function cut(whole: HTMLCanvasElement, { x, y, width, height }: Box): HTMLCanvasElement {
	if (x === 0 && y === 0 && width === whole.width && height === whole.height) return whole;
	const piece = sheet(width, height);
	piece.drawImage(whole, -x, -y);
	return piece.canvas;
}
