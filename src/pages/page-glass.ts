import { Component, normalizePath, type App, type TAbstractFile, type View } from 'obsidian';
import type { PageGlass, PageRule } from '../settings/model';
import type { BakeResult } from './bake';
import { DrawnViews } from './drawn-views';
import type { GlassPane, PageTone, PaneLook } from './glass-pane';
import { GlassPicture } from './glass-picture';
import { alone, type Place } from './framing';
import { NotePane } from './note-pane';
import { leaderOf, ruleFor, ruleForAll } from './page-rules';
import { subjectOf } from './page-views';
import { PictureStore, pictureSource } from './picture-store';
import { WindowPicture } from './window-picture';

export interface PageState {
	rules: readonly PageRule[];
	/** Null while no glass should show at all. */
	tone: PageTone | null;
}

/**
 * Whether a note is open in something that lies over the workspace. Some plugins show whole notes in
 * small floating windows. Those have no room for a margin and capsules, the header is folded away
 * there, and a glance at a note should not have to wait for a picture to be drawn. The app's own
 * preview of a link has no glass either.
 */
function isFloating(page: HTMLElement): boolean {
	return page.closest('.popover, .modal') !== null;
}

/** What was left this short a time ago comes back without a new drawing. The way to a note and back home is a frequent one. */
const RESTING_MS = 60_000;
/** Of so many notes at most. Each of them keeps a canvas. */
const MAX_RESTING = 3;

/** Puts glass behind every open note that has a rule, in every window, and takes it away again. */
export class PageGlassLayer extends Component {
	private readonly panes = new Map<HTMLElement, NotePane>();
	/** The wallpapers of notes that have one to themselves. */
	private readonly own = new Map<HTMLElement, GlassPicture>();
	/** The one that fills the main window, and the note that it belongs to. */
	private window: WindowPicture | null = null;
	private leader: HTMLElement | null = null;
	/** The rule whose wallpaper that is. */
	private windowRule: string | null = null;
	/** The notes that lie on it, the leading one first. */
	private inWindow: readonly HTMLElement[] = [];
	/** Notes that were left a moment ago, and the window if that was left too. */
	private readonly resting = new Map<HTMLElement, NotePane>();
	private restingWindow: WindowPicture | null = null;
	private restTimer: number | null = null;
	private readonly pictures = new PictureStore();
	/** How every page with a wallpaper to itself was drawn last. */
	private readonly results = new Map<HTMLElement, BakeResult>();
	private readonly listeners = new Set<() => void>();
	private drawnViews: DrawnViews | null = null;
	private viewTimer: number | null = null;
	private active = false;

	constructor(
		private readonly app: App,
		private readonly state: () => PageState,
	) {
		super();
	}

	override onload(): void {
		const { workspace, vault } = this.app;
		workspace.onLayoutReady(() => {
			this.active = true;
			this.sync();
		});
		this.registerEvent(workspace.on('layout-change', () => this.sync()));
		this.registerEvent(workspace.on('file-open', () => this.sync()));
		this.registerEvent(workspace.on('active-leaf-change', () => this.sync()));
		this.registerEvent(
			workspace.on('css-change', () => {
				this.drawnViews?.forget();
				this.tuneViews();
			}),
		);
		const refreshIfWallpaper = (file: TAbstractFile): void => {
			if (this.state().rules.some(({ glass }) => glass.source === 'image' && normalizePath(glass.image) === file.path)) this.sync();
		};
		this.registerEvent(vault.on('create', refreshIfWallpaper));
		this.registerEvent(vault.on('modify', refreshIfWallpaper));
		this.registerEvent(vault.on('delete', refreshIfWallpaper));
		this.registerEvent(vault.on('rename', refreshIfWallpaper));
	}

	override onunload(): void {
		this.active = false;
		this.clear();
		if (this.viewTimer !== null) window.clearTimeout(this.viewTimer);
		this.drawnViews?.remove();
		this.pictures.clear();
	}

	private clear(): void {
		this.letGo();
		this.window?.remove();
		this.window = null;
		this.leader = null;
		this.windowRule = null;
		this.inWindow = [];
		for (const picture of this.own.values()) picture.pause();
		for (const pane of this.panes.values()) pane.remove();
		this.own.clear();
		this.panes.clear();
		this.results.clear();
	}

	private rest(host: HTMLElement, pane: NotePane): void {
		pane.rest();
		this.resting.set(host, pane);
		for (const oldest of this.resting.keys()) {
			if (this.resting.size <= MAX_RESTING) break;
			this.resting.get(oldest)?.remove();
			this.resting.delete(oldest);
		}
		this.letGoSoon();
	}

	private letGoSoon(): void {
		if (this.restTimer !== null) window.clearTimeout(this.restTimer);
		this.restTimer = window.setTimeout(() => this.letGo(), RESTING_MS);
	}

	/** Gives back everything that has not been needed again. */
	private letGo(): void {
		if (this.restTimer !== null) window.clearTimeout(this.restTimer);
		this.restTimer = null;
		for (const pane of this.resting.values()) pane.remove();
		this.resting.clear();
		this.restingWindow?.remove();
		this.restingWindow = null;
	}

	/** The pane of a note, which can be one that was there a moment ago. */
	private paneOf(host: HTMLElement): NotePane {
		const known = this.panes.get(host);
		if (known) return known;
		const rested = this.resting.get(host);
		this.resting.delete(host);
		if (rested?.resume()) return rested;
		rested?.remove();
		return new NotePane(host);
	}

	/** Compares what is open with the rules. Cheap when nothing changed. */
	sync(): void {
		if (!this.active) return;
		this.dress();
		this.tuneViews();
	}

	/** Brings the views that paint themselves up to date, once for everything that happens at the same time. */
	private tuneViews(): void {
		this.viewTimer ??= window.setTimeout(() => {
			this.viewTimer = null;
			const views: View[] = [];
			this.app.workspace.iterateAllLeaves(({ view }) => views.push(view));
			(this.drawnViews ??= new DrawnViews(this.app.workspace.containerEl.ownerDocument.body)).update(views);
		});
	}

	private dress(): void {
		const { rules, tone } = this.state();
		if (!tone || rules.length === 0) {
			this.clear();
			return;
		}
		const wanted = this.openPages(rules);
		this.leader = this.leaderAmong(wanted);
		const forAll = ruleForAll(rules);
		// Glass for every note stays when something else is in front, such as a drawing, or a page with a wallpaper to itself.
		const leading = (this.leader && wanted.get(this.leader)) ?? (forAll?.glass.sidebars ? forAll : null);
		// While a wallpaper fills the window, the sidebars are part of that, and so are the notes in them.
		if (leading) for (const host of wanted.keys()) if (this.isInSidebar(host)) wanted.delete(host);
		const inWindow = new Set(Array.from(wanted).flatMap(([host, { id }]) => (id === leading?.id && this.isBesideSidebars(host) ? [host] : [])));
		// One that will fill the window has nothing to draw while it is in the background.
		for (const [host, { glass }] of wanted) if (glass.sidebars && !inWindow.has(host) && this.isBesideSidebars(host) && !host.isShown()) wanted.delete(host);
		for (const [host, pane] of this.panes) {
			if (wanted.has(host) && pane.isUsable) continue;
			this.own.get(host)?.pause();
			this.own.delete(host);
			this.panes.delete(host);
			this.results.delete(host);
			if (pane.isUsable && pane.last) this.rest(host, pane);
			else pane.remove();
		}
		this.windowRule = leading?.id ?? null;
		if (!leading && this.window) {
			this.window.rest();
			this.restingWindow = this.window;
			this.window = null;
			this.letGoSoon();
		}
		this.window?.keepOnly(inWindow);
		for (const [host, rule] of wanted) {
			if (inWindow.has(host)) continue;
			const pane = this.paneOf(host);
			this.panes.set(host, pane);
			const picture = this.own.get(host) ?? new GlassPicture(host, this.pictures, this.drawn);
			this.own.set(host, picture);
			picture.show(this.lookOf(rule.glass, tone), [pane, pane.header]);
		}
		this.inWindow = [...inWindow].sort((a, b) => Number(b === this.leader) - Number(a === this.leader));
		if (!leading) return;
		const { containerEl } = this.app.workspace;
		this.window ??= this.restingWindow ?? new WindowPicture(this.windowFrame, containerEl, this.pictures, this.drawn, () => this.giveUp(this.inWindow), () => this.sync());
		this.restingWindow = null;
		this.window.fill(this.lookOf(leading.glass, tone), this.inWindow);
	}

	/** Notes that lie on the glass of the window need none of their own any longer. They keep it until that is there. */
	private giveUp(hosts: readonly HTMLElement[]): void {
		for (const host of hosts) {
			this.own.get(host)?.pause();
			this.own.delete(host);
			this.panes.get(host)?.remove();
			this.panes.delete(host);
			this.results.delete(host);
			this.resting.get(host)?.remove();
			this.resting.delete(host);
		}
	}

	/** The page whose wallpaper fills the main window, if there is one on the screen that asks for it. */
	private leaderAmong(pages: ReadonlyMap<HTMLElement, PageRule>): HTMLElement | null {
		const asking = Array.from(pages).flatMap(([host, { glass }]) => (glass.sidebars && this.isBesideSidebars(host) && host.isShown() ? [host] : []));
		return leaderOf(asking, this.app.workspace.getMostRecentLeaf()?.view.containerEl ?? null, this.leader, (one, other) => pages.get(one) === pages.get(other));
	}

	/** What a wallpaper fills in the main window. */
	private get windowFrame(): HTMLElement {
		const { containerEl } = this.app.workspace;
		return containerEl.closest<HTMLElement>('.app-container') ?? containerEl;
	}

	/** Whether a note lies in the middle of the main window. Stacked tabs slide over each other, and a wallpaper that stands still does not go with that. */
	private isBesideSidebars(host: HTMLElement): boolean {
		return this.app.workspace.containerEl.contains(host) && host.closest('.mod-root') !== null && host.closest('.mod-stacked') === null;
	}

	private isInSidebar(host: HTMLElement): boolean {
		return this.app.workspace.containerEl.contains(host) && host.closest('.mod-sidedock') !== null;
	}

	/** The strongest veil among the open pages of a rule, in percent, or null while none is open. */
	shownOpacity(ruleId: string): number | null {
		const shown = this.resultsOf(ruleId).map(({ veil }) => Math.round(veil * 100));
		return shown.length > 0 ? Math.max(...shown) : null;
	}

	/**
	 * What the wallpaper of a rule fills, or would fill with or without the sidebars, and where in that the note lies. Null while
	 * no page of it can have glass. Of several it is the one used last.
	 */
	shownPlace(ruleId: string, withSidebars = ruleId === this.windowRule): Place | null {
		// The glass of all notes stays in the window while something else is in front of them.
		const host = this.lastUsed(ruleId) ?? (ruleId === this.windowRule ? this.app.workspace.containerEl.querySelector<HTMLElement>('.mod-root') : null);
		if (!host) return null;
		const note = host.getBoundingClientRect();
		if (!withSidebars || !this.isBesideSidebars(host)) return alone({ width: host.clientWidth, height: host.clientHeight });
		const frame = this.windowFrame;
		const { x, y } = frame.getBoundingClientRect();
		return { frame: { width: frame.clientWidth, height: frame.clientHeight }, note: { x: note.x - x, y: note.y - y, width: note.width, height: note.height } };
	}

	/** The colors of the text on the same page, or null while it is not drawn. */
	shownInks(ruleId: string): Pick<BakeResult, 'text' | 'heading' | 'legible' | 'deep' | 'sides'> | null {
		const host = this.lastUsed(ruleId);
		return (host && this.resultOf(host)) ?? null;
	}

	private resultOf(host: HTMLElement): BakeResult | null {
		return this.results.get(host) ?? this.window?.resultFor(host) ?? null;
	}

	private lastUsed(ruleId: string): HTMLElement | undefined {
		const pages = this.shownPages(ruleId);
		const recent = this.app.workspace.getMostRecentLeaf()?.view.containerEl;
		return pages.find((page) => page === recent) ?? pages[0];
	}

	/** The picture that a page has as its wallpaper, as it is in its file. Null when it has none, or one that cannot be shown. */
	async pictureOf(glass: PageGlass): Promise<HTMLImageElement | null> {
		const url = this.imageUrl(glass);
		return url === null ? null : this.pictures.load(url);
	}

	/**
	 * Without tabs in the background, which are not drawn again. What they last showed says nothing about the rule as it is now.
	 * And without notes in the sidebars while those belong to a wallpaper that fills the window.
	 */
	private shownPages(ruleId: string): HTMLElement[] {
		return Array.from(this.openPages(this.state().rules)).flatMap(([host, { id }]) => (id === ruleId && host.isShown() && !(this.window && this.isInSidebar(host)) ? [host] : []));
	}

	private resultsOf(ruleId: string): BakeResult[] {
		return this.shownPages(ruleId).flatMap((host) => this.resultOf(host) ?? []);
	}

	imageMissing(glass: PageGlass): boolean {
		return glass.source === 'image' && glass.image !== '' && this.imageUrl(glass) === null;
	}

	/** Called after a page was drawn. Returns the unsubscribe function. */
	onDrawn(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private openPages(rules: readonly PageRule[]): Map<HTMLElement, PageRule> {
		const pages = new Map<HTMLElement, PageRule>();
		this.app.workspace.iterateAllLeaves(({ view }) => {
			const path = isFloating(view.containerEl) ? null : subjectOf(view);
			const rule = path === null ? null : ruleFor(rules, path);
			if (rule) pages.set(view.containerEl, rule);
		});
		return pages;
	}

	private lookOf(glass: PageGlass, tone: PageTone): PaneLook {
		const picture = pictureSource(glass, this.imageUrl(glass), tone.dark);
		return { glass, tone, picture, fallback: { scene: glass.scene, dark: tone.dark } };
	}

	private imageUrl(glass: PageGlass): string | null {
		if (glass.source !== 'image' || !glass.image) return null;
		const file = this.app.vault.getFileByPath(normalizePath(glass.image));
		return file ? this.app.vault.getResourcePath(file) : null;
	}

	private readonly drawn = (pane: GlassPane, result: BakeResult): void => {
		this.tuneViews();
		// What lies around the notes has no say in what the dialog shows.
		if (!pane.leads) return;
		if (this.panes.get(pane.host) === pane) this.results.set(pane.host, result);
		for (const listener of this.listeners) listener();
	};
}
