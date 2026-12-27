import { bakeGlass, shadowBox, sheet, type BakeResult, type GlassPanel } from './bake';
import type { Box, Size } from './framing';
import { AWAY_CLASS, finishOf, moodSubject, recalled, sidesSubject, type GlassPane, type PaneLayout, type PaneLook } from './glass-pane';
import type { Lead } from './palette';
import type { PictureStore } from './picture-store';
import { refitGlass } from './refit';

/** A note that just opened gets its title a moment later, and the capsule around it has to fit. */
const FIRST_DRAW_MS = 50;
/** Wait this long after the last change before drawing at full sharpness. */
const SETTLE_MS = 180;
/** Changes that come faster than this are part of one drag. */
const DRAG_MS = 400;
/** After glass was last fitted to its place, the finished drawing waits no longer than this for a button that is held down. */
const HELD_MS = 2000;
/** How sharp a draft is, and how sharp on a computer that takes longer than this for one. What is dragged should follow the pointer, and the sharp version comes when it rests. */
const DRAFT_DENSITY = { usual: 0.5, slow: 0.36 } as const;
const SLOW_DRAFT_MS = 32;
/** Beyond this the canvas costs more memory than its sharpness is worth. */
const MAX_PIXELS = 9_000_000;
/** A picture that is at hand comes back sooner than anything can move. */
const STILL_MS = 1;
/** So few pixels are drawn so quickly that a draft of them would be of no use. */
const LITTLE = 300_000;
/** So many looks are remembered: the one in use, and those that it can come back to in a moment. */
const KEPT_LOOKS = 3;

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
	/** Where it lies and what glass it has, as text. Every drawing asks for that several times, and a layout does not change once it is measured. */
	shape: string;
}

/** A look as text, for the same reason. Nothing changes a look once it is made. */
const lookTexts = new WeakMap<PaneLook, string>();

function textOf(look: PaneLook): string {
	let text = lookTexts.get(look);
	if (text === undefined) {
		text = JSON.stringify(look);
		lookTexts.set(look, text);
	}
	return text;
}

/**
 * One wallpaper with glass on it, and the panes that show it: a note alone, or a whole window. It draws a
 * pane when something about it has changed.
 */
export class GlassPicture {
	/** Drawing all of it takes long enough to be felt. */
	protected readonly isLarge: boolean = false;
	private look: PaneLook | null = null;
	/** The looks that were asked for last. */
	private readonly recent: PaneLook[] = [];
	private isPaused = true;
	protected panes: readonly GlassPane[] = [];
	private readonly doc: Document;
	private readonly observer: ResizeObserver;
	/** What is watched, and how large it was when it was last heard of. */
	private readonly observed = new Map<Element, string | null>();
	private incomplete = false;
	private lastChange = 0;
	/** How sharp the last drawing was to be. */
	private sharp = 0;
	/** When glass was last fitted to its place. */
	private lastFit = 0;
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

	private get view(): typeof window {
		return this.doc.defaultView ?? window;
	}

	/**
	 * The same settings are the same look. Panes and windows remember by the object what they have found out about a
	 * look, and every call comes with a new one. So one that comes back is the one that it was, also when another has
	 * been asked for in between and was never drawn, as happens with a quick step to another page and back.
	 */
	private known(look: PaneLook): PaneLook {
		const said = textOf(look);
		const at = this.recent.findIndex((one) => textOf(one) === said);
		const [same = look] = at < 0 ? [] : this.recent.splice(at, 1);
		this.recent.push(same);
		if (this.recent.length > KEPT_LOOKS) this.recent.shift();
		return same;
	}

	/** Cheap when nothing changed. */
	show(asked: PaneLook, panes: readonly GlassPane[]): void {
		const isBack = this.isPaused;
		this.isPaused = false;
		const look = this.known(asked);
		const isSameLook = look === this.look;
		const isSame = !isBack && isSameLook && panes.length === this.panes.length && panes.every((pane, index) => pane === this.panes[index]);
		for (const pane of panes) {
			// A pause takes everything off the panes.
			if (isBack || !isSameLook || !this.panes.includes(pane)) pane.prepare(look.glass);
			pane.onLost = () => {
				pane.drawnKey = '';
				// The copy of its last picture is gone with it.
				pane.forget();
				this.changed();
			};
			pane.onMoved = () => this.changed(true);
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
			// A hand that rests in the middle of a drag goes on at any moment, and a drawing that is under way cannot be stopped
			// for it. Counted from the last fitting and not from the last change of any kind, or a clock in the status bar
			// would put the picture off with every second.
			const still = performance.now() - this.lastFit;
			if (waitsForHand(this.panes, this.sharp, activeDocument.documentElement.matches(':active'), still)) {
				this.drawIn(Math.min(SETTLE_MS, HELD_MS - still), canBeRough);
				return;
			}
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
	 * While something is being dragged the glass follows at once: fitted to its new place where that can be, as a rough
	 * version where not, and as it should be where little has changed. The finished picture comes when it rests.
	 * A large picture takes its time, and when it makes room for a sidebar, one change follows another.
	 * So there whatever gets another size is treated like a drag.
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
		this.sharp = sharp;
		this.enter(look);
		const before = this.layOut(look);
		for (const { pane, layout } of before.filter((laid) => !(laid.pane.isWorn && laid.pane.hasDressed(laid.layout)) && !this.isStale(laid, look, sharp, true))) {
			// Its canvas still shows this from the last time.
			if (!pane.last) continue;
			pane.wear(pane.last, look, { ...layout, area: shownArea(layout.area, pane.drawnDensity) });
			this.onDrawn(pane, pane.last);
			this.agree();
		}
		// A picture that could not be read may be there by now.
		const stale = before.filter((laid) => this.incomplete || this.isStale(laid, look, sharp, draft));
		// So little that it is drawn as it should be before the next frame is drawn that way, as it always was: a title that
		// gets longer, or one more word in the status bar.
		const isRough = draft && stale.reduce((sum, { layout: { area } }) => sum + area.width * area.height, 0) * sharp ** 2 > LITTLE;
		// While more than that moves, glass that only lies elsewhere or has another size is fitted to it. Only what is left
		// is drawn, roughly and in the colours of the last finished drawing, however little it is: by itself it would
		// find its colours anew for where it lies at this moment, and again when everything has come to rest.
		const due = isRough || (draft && stale.some(({ pane }) => pane.slides)) ? this.refit(look, before, stale, { width, height }, sharp) : stale;
		if (due.length === 0) return;
		// Half of a large screen is still a lot.
		const slow = Math.min(DRAFT_DENSITY.slow, Math.sqrt(LITTLE / (width * height)) / sharp);
		const density = isRough ? sharp * (this.slowDrafts < 2 ? DRAFT_DENSITY.usual : slow) : sharp;
		if (!this.incomplete && !due.some((laid) => this.isStale(laid, look, density, draft))) return;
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
			// Asked once for all panes: this reads the size of the window, and every pane that is dressed below would have the app lay it out again for the next.
			const wall = this.wallBehind(look) ?? '';
			const first = this.leader(look);
			now.sort((one, other) => Number(other.pane === first) - Number(one.pane === first));
			// The strip above a page gets the shadows of its capsules from behind both canvases for as long as it is only
			// fitted to its place. They are covered once the page is a picture again, so the strip becomes one in the same go.
			const drawWithStrip = (laid: Laid): void => {
				this.drawPane(laid, look, wallpaper, wall, density, isRough);
				for (const strip of now) if (strip.pane.under === laid.pane && strip.pane.isRefitted) this.drawPane(strip, look, wallpaper, wall, density, isRough);
			};
			for (const laid of now) {
				// What only gets sharper can wait for its turn.
				if (!isMended && !isRough && laid.pane.drawnKey === this.keyOf(laid, look)) later.push(laid);
				else if (isMended || this.isStale(laid, look, density, draft)) drawWithStrip(laid);
			}
			if (isRough && this.slowDrafts < 2) this.slowDrafts = performance.now() - started > SLOW_DRAFT_MS ? this.slowDrafts + 1 : 0;
			for (const laid of later) {
				if (!this.isStale(laid, look, density, draft)) continue;
				// Between two of them the window gets the time to answer.
				await new Promise((resolve) => window.setTimeout(resolve));
				if (isOver()) return;
				drawWithStrip(laid);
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

	/** What tells the wallpaper that lies behind all panes from any other. Null where no such wallpaper is on the screen, so that every pane has to show its own piece of it. */
	protected wallBehind(_look: PaneLook): string | null {
		return null;
	}

	/** That wallpaper as the flat part of the glass shows it. */
	protected wallThrough(_look: PaneLook): HTMLCanvasElement | null {
		return null;
	}

	/**
	 * Fits the glass of those panes to its new place whose panels lie elsewhere or have another size, and nothing else
	 * about them has changed, as `refit.ts` explains. That takes no time to speak of, so what is dragged has its glass in
	 * every frame. Returns the panes that have to be drawn.
	 */
	private refit(look: PaneLook, all: readonly Laid[], stale: Laid[], frame: Size, sharp: number): Laid[] {
		const wall = this.incomplete ? null : this.wallBehind(look);
		if (wall === null) return stale;
		const able = stale.flatMap((laid) => {
			const { pane, layout } = laid;
			const { last } = pane;
			const key = this.keyOf(laid, look);
			// One that lies where it lay is only not sharp enough yet.
			if (!last || pane.drawnKey === key) return [];
			// As sharp as the picture that it is made from.
			const density = Math.min(sharp, pane.drawnDensity);
			const piece = pixelsOf(layout.area, density);
			const panels = seenFrom(piece, density, layout.panels);
			return pane.fitsTo(this.styleOf(pane, look) + wall, panels, density) ? [{ laid, last, key, density, piece, panels }] : [];
		});
		// The strip above a page lies on the canvas of that page, and gets the shadows of its capsules from behind both. So
		// a strip is fitted only where the canvas under it is clear: fitted in this turn, or before it and still as it
		// should be. Above a page that is a picture, the strip is drawn as one.
		const isClear = (page: GlassPane, isFitted: boolean): boolean => isFitted || (page.isRefitted && !stale.some(({ pane }) => pane === page));
		const fitting = able.filter(({ laid: { pane } }) => !pane.under || isClear(pane.under, able.some((other) => other.laid.pane === pane.under)));
		// Only now, when there is something to fit: this can mean a copy of the whole wall.
		const ground = fitting.length > 0 ? this.wallThrough(look) : null;
		if (!ground) return stale;
		// A finished drawing that is still on its way was for where things lay before.
		this.latest += 1;
		// Before anything is moved: this asks how large the window is, and after that the app would have to lay everything out a second time to answer.
		this.surround(look, all);
		const fitted = new Set<GlassPane>();
		// Pages first, because a strip goes by what has become of its page.
		for (const { laid, last, key, density, piece, panels } of [...fitting.filter((one) => !one.laid.pane.under), ...fitting.filter((one) => one.laid.pane.under)]) {
			const { pane, layout } = laid;
			if (pane.under && !isClear(pane.under, fitted.has(pane.under))) continue;
			const from = pane.original();
			if (!from) continue;
			const whole = { width: Math.max(1, Math.round(frame.width * density)), height: Math.max(1, Math.round(frame.height * density)) };
			refitGlass(pane.canvas, { from, ground, whole, piece, density, panels, dress: last.dress, background: look.tone.background, isLoose: pane.floats });
			const shown = { ...layout, area: shownArea(layout.area, density) };
			if (pane.isWorn && pane.hasDressed(layout)) pane.move(shown);
			else pane.wear(last, look, shown);
			pane.drawnKey = key;
			pane.drawnDensity = density;
			fitted.add(pane);
		}
		if (fitted.size > 0) this.lastFit = performance.now();
		return stale.filter(({ pane }) => !fitted.has(pane));
	}

	private layOut({ glass }: PaneLook): Laid[] {
		const origin = this.frame.getBoundingClientRect();
		const seen: { pane: GlassPane; layout: PaneLayout }[] = [];
		for (const pane of this.panes) {
			const layout = pane.measure(glass, origin, origin);
			// Where a sidebar was, there is something else right after it has closed.
			pane.canvas.classList.toggle(AWAY_CLASS, !layout);
			// Glass that was only fitted to its place must not come back as it went. What it lies on may be a picture by then.
			if (!layout && pane.isRefitted) pane.drawnKey = '';
			if (!layout) pane.releaseSoon();
			// Folded down to nothing, a page keeps its last picture and with it the colours that go with that. The strip above it need not have any glass.
			else if (layout.panels.length > 0 || pane.under) seen.push({ pane, layout });
			if (layout) pane.keepPixels();
		}
		const finish = { shadow: glass.shadow / 100, depth: glass.depth / 100 };
		return seen.map(({ pane, layout }) => {
			const others = seen.filter((other) => other.pane !== pane && other.pane.under !== pane && !other.pane.floats);
			const beside = others.flatMap((other) => other.layout.panels.flatMap((panel) => near(panel, layout.open ?? layout.area, shadowBox(panel, finish)) ?? []));
			return { pane, layout, beside, shape: JSON.stringify([layout.area, layout.panels, beside]) };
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

	/** All that the picture of a pane depends on apart from where things lie. */
	private styleOf(pane: GlassPane, look: PaneLook): string {
		const under = pane.under?.last?.dress;
		return textOf(look) + JSON.stringify(under ? [under.needs.text, under.page.color, under.page.natural, under.page.strength] : this.leadFor(pane, look));
	}

	private keyOf({ pane, shape }: Laid, look: PaneLook): string {
		return this.styleOf(pane, look) + shape;
	}

	private isStale(laid: Laid, look: PaneLook, density: number, draft: boolean): boolean {
		return isBehind(laid.pane, this.keyOf(laid, look), density, draft);
	}

	private drawPane(laid: Laid, look: PaneLook, { sheet: whole, isStandIn }: Wallpaper, wall: string, density: number, draft: boolean): void {
		const { pane, layout, beside } = laid;
		const piece = pixelsOf(layout.area, density);
		const own = <T extends Box>(panels: readonly T[]): T[] => seenFrom(piece, density, panels);
		const picture = isStandIn ? look.fallback : look.picture;
		const subject = moodSubject(picture, look.glass);
		const chosen = sidesSubject(look.glass);
		// Only while nothing but sizes change. A look that somebody has tried and taken back must not leave its shade behind.
		const settled = pane.settled?.look === look ? pane.settled : null;
		const result = bakeGlass(pane.canvas, {
			picture: cut(whole, piece),
			density,
			panels: own(layout.panels),
			beside: own(beside),
			lead: this.leadFor(pane, look),
			isLoose: pane.floats,
			under: pane.under?.last?.dress ?? null,
			rough: draft,
			...(draft ? recalled(pane.settled, subject, chosen) : {}),
			wasFitted: settled?.sides?.fitted ?? null,
			dress: draft ? (settled?.dress ?? null) : null,
			seen: pane.viewsOf(JSON.stringify([picture, whole.width, whole.height, piece, look.glass.blur, look.tone.background])),
			finish: finishOf(look),
		});
		if (!draft) {
			pane.settled = { look, dress: result.dress, subject, chosen, mood: result.mood, sides: result.sides };
		}
		pane.keep(density, own(layout.panels), this.styleOf(pane, look) + wall);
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

/**
 * Whether a pane has to be drawn again to show what `key` stands for, as sharp as `density`. Glass that was only fitted
 * to its place will do for a draft, and never for the finished picture.
 */
export function isBehind(pane: Pick<GlassPane, 'drawnKey' | 'drawnDensity' | 'isRefitted'>, key: string, density: number, draft: boolean): boolean {
	if (pane.drawnKey !== key) return true;
	return pane.isRefitted ? !draft : pane.drawnDensity < density;
}

/**
 * Whether the finished drawing can wait for the mouse button to come up. It can while glass on the screen was fitted to
 * its place, which is as sharp as it was and has only the edge of before. A rough draft is blurred, and so is glass
 * that was fitted from one, and that is put right at once. `still` is the time since glass was last fitted, ms.
 */
export function waitsForHand(panes: readonly Pick<GlassPane, 'isWorn' | 'isRefitted' | 'drawnDensity'>[], sharp: number, isHeld: boolean, still: number): boolean {
	if (!isHeld || still >= HELD_MS) return false;
	return panes.some((pane) => pane.isWorn && pane.isRefitted) && !panes.some((pane) => pane.isWorn && pane.drawnDensity < sharp);
}

/** Panels as they lie seen from the corner of a piece of the wallpaper. */
function seenFrom<T extends Box>(piece: Box, density: number, panels: readonly T[]): T[] {
	return panels.map((panel) => ({ ...panel, x: panel.x - piece.x / density, y: panel.y - piece.y / density }));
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
