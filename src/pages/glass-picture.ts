import { bakeGlass, shadowBox, sheet, type BakeResult, type GlassPanel } from './bake';
import type { Box, Size } from './framing';
import { AWAY_CLASS, finishOf, moodSubject, recalled, sidesSubject, type GlassPane, type PaneLayout, type PaneLook } from './glass-pane';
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
const LITTLE = 300_000;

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
 * pane when something about it has changed.
 */
export class GlassPicture {
	/** Drawing all of it takes long enough to be felt. */
	protected readonly isLarge: boolean = false;
	private look: PaneLook | null = null;
	private isPaused = true;
	protected panes: readonly GlassPane[] = [];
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
		const isBack = this.isPaused;
		this.isPaused = false;
		const isSameLook = JSON.stringify(look) === JSON.stringify(this.look);
		const isSame = !isBack && isSameLook && panes.length === this.panes.length && panes.every((pane, index) => pane === this.panes[index]);
		for (const pane of panes) {
			// A pause takes everything off the panes.
			if (isBack || !isSameLook || !this.panes.includes(pane)) pane.prepare(look.glass);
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

	/** Draws nothing more until it is shown again. The panes keep what they have. */
	pause(): void {
		this.isPaused = true;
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

	/**
	 * Draws the sharp version. All of a window in one go would keep the app from answering for a while, so the first time
	 * a rough one comes before it. That is there sooner, and then one pane after the other gets sharp.
	 */
	private drawIn(delay: number, canBeRough = this.isLarge): void {
		this.timer = window.setTimeout(() => {
			this.timer = null;
			const isRough = canBeRough && this.panes.every(({ drawnDensity }) => drawnDensity === 0);
			void this.draw(isRough).then(() => {
				if (isRough && this.timer === null && !this.isPaused) this.drawIn(0, false);
			});
		}, delay);
	}

	private dropDraft(): void {
		if (this.draftFrame !== null) this.view.cancelAnimationFrame(this.draftFrame);
		this.draftFrame = null;
	}

	/**
	 * Draws a rough version at once while something is being dragged, and the sharp one when it rests.
	 * A large picture takes its time, and when it makes room for a sidebar, one change follows another.
	 * So there the rough version comes first whenever something has another size.
	 */
	private changed(isLayout = false): void {
		if (this.isPaused || !this.look) return;
		const now = performance.now();
		const isFirst = this.panes.every((pane) => !pane.isWorn);
		// A change while the button is down is the beginning of a drag. What a click does comes after it is released.
		const isHeld = activeDocument.documentElement.matches(':active');
		const dragging = !isFirst && (isHeld || now - this.lastChange < DRAG_MS || (isLayout && this.isLarge));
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
		this.draftFrame ??= this.view.requestAnimationFrame(() => {
			this.draftFrame = null;
			void this.draw(true);
		});
	}

	private async draw(draft: boolean): Promise<void> {
		const { look } = this;
		if (!look || this.isPaused) return;
		if (!draft) this.dropDraft();
		const { width, height } = this.frame.getBoundingClientRect();
		// Tabs in the background have no size. The observer reports back when they are shown.
		if (width < 1 || height < 1) {
			for (const pane of this.panes) pane.releaseSoon();
			return;
		}
		const sharp = Math.min(this.view.devicePixelRatio, Math.sqrt(MAX_PIXELS / (width * height)));
		this.enter(look);
		const before = this.layOut(look);
		for (const { pane, layout } of before.filter((laid) => !(laid.pane.isWorn && laid.pane.hasDressed(laid.layout)) && !this.isStale(laid, look, sharp))) {
			// Its canvas still shows this from the last time.
			if (!pane.last) continue;
			pane.wear(pane.last, look, { ...layout, area: shownArea(layout.area, pane.drawnDensity) });
			this.onDrawn(pane, pane.last);
			this.agree();
		}
		// A picture that could not be read may be there by now.
		const due = before.filter((laid) => this.incomplete || this.isStale(laid, look, sharp));
		if (due.length === 0) return;
		const isRough = draft && due.reduce((sum, { layout: { area } }) => sum + area.width * area.height, 0) * sharp ** 2 > LITTLE;
		// Half of a large screen is still a lot.
		const slow = Math.min(DRAFT_DENSITY.slow, Math.sqrt(LITTLE / (width * height)) / sharp);
		const density = isRough ? sharp * (this.slowDrafts < 2 ? DRAFT_DENSITY.usual : slow) : sharp;
		if (!this.incomplete && !due.some((laid) => this.isStale(laid, look, density))) return;
		// Drafts are dropped while an earlier drawing still loads its picture.
		if (draft && this.loading > 0) return;
		const turn = ++this.latest;
		const isOver = (): boolean => this.isPaused || turn !== this.latest;

		try {
			this.loading += 1;
			const size = { width: Math.max(1, Math.round(width * density)), height: Math.max(1, Math.round(height * density)) };
			const asked = performance.now();
			const wallpaper = await this.wallpaper(look, size).finally(() => (this.loading -= 1));
			if (!wallpaper || isOver()) return;
			const started = performance.now();
			const isMended = this.incomplete && !wallpaper.isStandIn;
			this.incomplete = wallpaper.isStandIn;
			// Measured again if loading took time, or if the page makes room for the glass only now. Asking for the
			// layout twice in every step of a drag would take as long as the drawing.
			const isMoved = this.begin(look, wallpaper, density) || started - asked > STILL_MS;
			const later: Laid[] = [];
			const now = isMoved ? this.layOut(look) : before;
			this.surround(look, now);
			const first = this.leader(look);
			now.sort((one, other) => Number(other.pane === first) - Number(one.pane === first));
			for (const laid of now) {
				// What only gets sharper can wait for its turn.
				if (!isMended && !isRough && laid.pane.drawnDensity > 0 && laid.pane.drawnKey === this.keyOf(laid, look)) later.push(laid);
				else if (isMended || this.isStale(laid, look, density)) this.drawPane(laid, look, wallpaper, density, isRough);
			}
			if (isRough && this.slowDrafts < 2) this.slowDrafts = performance.now() - started > SLOW_DRAFT_MS ? this.slowDrafts + 1 : 0;
			for (const laid of later) {
				if (!this.isStale(laid, look, density)) continue;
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

	/** Called before anything is measured. A picture that comes back can take its place at once. */
	protected enter(_look: PaneLook): void {}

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
			// Where a sidebar was, there is something else right after it has closed.
			pane.canvas.classList.toggle(AWAY_CLASS, !layout);
			if (!layout) pane.releaseSoon();
			// Folded down to nothing, a page keeps its last picture and with it the colours that go with that. The strip above it need not have any glass.
			else if (layout.panels.length > 0 || pane.under) seen.push({ pane, layout });
			if (layout) pane.keepPixels();
		}
		const finish = { shadow: glass.shadow / 100, depth: glass.depth / 100 };
		return seen.map(({ pane, layout }) => {
			const others = seen.filter((other) => other.pane !== pane && other.pane.under !== pane && !other.pane.floats);
			return { pane, layout, beside: others.flatMap((other) => other.layout.panels.flatMap((panel) => near(panel, layout.open ?? layout.area, shadowBox(panel, finish)) ?? [])) };
		});
	}

	/** What a pane has in common with the others. */
	protected leadFor(_pane: GlassPane, _look: PaneLook): Lead | null {
		return null;
	}

	/** The pane that the others go by, so it is drawn before them. */
	protected leader(_look: PaneLook): GlassPane | null {
		return null;
	}

	/** Called when a pane has been drawn. */
	protected learn(_pane: GlassPane, _look: PaneLook, _result: BakeResult): void {}

	private keyOf({ pane, layout: { area, panels }, beside }: Laid, look: PaneLook): string {
		const under = pane.under?.last?.dress;
		return JSON.stringify([look, area, panels, beside, under ? [under.needs.text, under.page.color, under.page.natural, under.page.strength] : this.leadFor(pane, look)]);
	}

	private isStale(laid: Laid, look: PaneLook, density: number): boolean {
		const { pane } = laid;
		return pane.drawnDensity < density || pane.drawnKey !== this.keyOf(laid, look);
	}

	private drawPane(laid: Laid, look: PaneLook, { sheet: whole, isStandIn }: Wallpaper, density: number, draft: boolean): void {
		const { pane, layout, beside } = laid;
		const piece = pixelsOf(layout.area, density);
		const own = <T extends Box>(panels: readonly T[]): T[] => panels.map((panel) => ({ ...panel, x: panel.x - piece.x / density, y: panel.y - piece.y / density }));
		const picture = isStandIn ? look.fallback : look.picture;
		const subject = moodSubject(picture, look.glass);
		const chosen = sidesSubject(look.glass);
		const result = bakeGlass(pane.canvas, {
			picture: cut(whole, piece),
			density,
			panels: own(layout.panels),
			beside: own(beside),
			lead: this.leadFor(pane, look),
			isLoose: pane.floats,
			under: pane.under?.last?.dress ?? null,
			rough: draft,
			...(draft ? recalled(pane.known, subject, chosen) : {}),
			// Only while nothing but sizes change. A look that somebody has tried and taken back must not leave its shade behind.
			wasFitted: pane.settled?.look === look ? (pane.known?.sides?.fitted ?? null) : null,
			dress: draft && pane.settled?.look === look ? pane.settled.dress : null,
			seen: pane.viewsOf(JSON.stringify([picture, whole.width, whole.height, piece, look.glass.blur, look.tone.background])),
			finish: finishOf(look),
		});
		if (!draft) {
			pane.known = { subject, chosen, mood: result.mood, sides: result.sides };
			pane.settled = { look, dress: result.dress };
		}
		this.learn(pane, look, result);
		// A draft is stretched in any case.
		pane.wear(result, look, draft ? layout : { ...layout, area: shownArea(layout.area, density) });
		pane.drawnKey = this.keyOf(laid, look);
		pane.drawnDensity = density;
		this.onDrawn(pane, result);
		this.agree();
	}

	/** Capsules in one row should not have two inks. Where one of them cannot have the colour that the user has chosen, none of them has it. */
	private agree(): void {
		const isPlain = this.panes.some(({ isWorn, last, canvas }) => isWorn && !canvas.classList.contains(AWAY_CLASS) && last !== null && last.capsules.length > 0 && last.plain === null);
		for (const pane of this.panes) pane.goPlain(isPlain);
	}
}

/** The piece of the wallpaper that belongs to an area, in whole pixels, so that it meets that of the next one. */
function pixelsOf({ x, y, width, height }: Box, density: number): Box {
	const [left, top] = [Math.round(x * density), Math.round(y * density)];
	return { x: left, y: top, width: Math.max(1, Math.round((x + width) * density) - left), height: Math.max(1, Math.round((y + height) * density) - top) };
}

/** Where that piece lies. Shown any larger or smaller than it is, it would lose its sharpness. */
export function shownArea(area: Box, density: number): Box {
	const { x, y, width, height } = pixelsOf(area, density);
	return { x: x / density, y: y / density, width: width / density, height: height / density };
}

/**
 * A panel whose shadow falls into an area, or null for any other. Without the part that is too far away to
 * matter there, or a tab with a longer name would be a reason to draw the sidebar beside it.
 */
export function near(panel: GlassPanel, area: Box, shadow: Box | null): GlassPanel | null {
	if (!shadow || shadow.x >= area.x + area.width || shadow.x + shadow.width <= area.x || shadow.y >= area.y + area.height || shadow.y + shadow.height <= area.y) return null;
	const room = shadow.width - panel.width + panel.radius * 2;
	const [left, right] = [Math.max(panel.x, area.x - room), Math.min(panel.x + panel.width, area.x + area.width + room)];
	return { ...panel, x: left, width: right - left };
}

/** A piece of a wallpaper, or all of it where that is what was asked for. */
function cut(whole: HTMLCanvasElement, { x, y, width, height }: Box): HTMLCanvasElement {
	if (x === 0 && y === 0 && width === whole.width && height === whole.height) return whole;
	const piece = sheet(width, height);
	piece.drawImage(whole, -x, -y);
	return piece.canvas;
}
