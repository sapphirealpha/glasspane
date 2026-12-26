import type { EditorView } from '@codemirror/view';
import { Component, MarkdownView, normalizePath, type App, type TAbstractFile, type View } from 'obsidian';
import type { PageGlass, PageRule } from '../settings/model';
import type { BakeResult } from './bake';
import { CursorRoom } from './caret';
import { DrawnViews, tellOfSize } from './drawn-views';
import { PAGE_CLASS, type GlassPane, type PageTone, type PaneLook } from './glass-pane';
import { GlassPicture } from './glass-picture';
import { alone, type Place } from './framing';
import { shownGlass } from './dark-picture';
import { NotePane } from './note-pane';
import { factsOf } from './page-facts';
import { isSameGlass, leaderOf, ruleFor, ruleForAll } from './page-rules';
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
/** Views that paint themselves are brought up to date before the next frame, or after this time if none comes. */
const TUNE_AT_LAST_MS = 100;

/** The glass of a note that has a wallpaper to itself. */
interface OwnGlass {
	pane: NotePane;
	picture: GlassPicture;
	/** How the page was drawn last. */
	result: BakeResult | null;
}

/** Puts glass behind every open note that has a rule, in every window, and takes it away again. */
export class PageGlassLayer extends Component {
	private readonly own = new Map<HTMLElement, OwnGlass>();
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
	private readonly listeners = new Set<() => void>();
	private drawnViews: DrawnViews | null = null;
	/** For the editors of notes on glass. The plugin hands its extension to the app. */
	readonly cursorRoom = new CursorRoom();
	private cancelTuning: (() => void) | null = null;
	private active = false;
	private isLookNew = false;

	constructor(
		private readonly app: App,
		private readonly state: () => PageState,
	) {
		super();
	}

	override onload(): void {
		const { workspace, vault, metadataCache } = this.app;
		const refreshIfWallpaper = (file: TAbstractFile): void => {
			const isShown = ({ source, image, dark }: PageGlass): boolean => source === 'image' && [image, dark?.image ?? ''].some((path) => normalizePath(path) === file.path);
			if (this.state().rules.some(({ glass }) => isShown(glass))) this.sync();
		};
		workspace.onLayoutReady(() => {
			this.active = true;
			this.sync();
			// Only from here on: while the vault loads, the app calls every file a new one.
			this.registerEvent(vault.on('create', refreshIfWallpaper));
			this.registerEvent(vault.on('modify', refreshIfWallpaper));
			this.registerEvent(vault.on('delete', refreshIfWallpaper));
			this.registerEvent(vault.on('rename', refreshIfWallpaper));
		});
		// Tags and properties are known a moment after the note is open, and can change while it is.
		this.registerEvent(metadataCache.on('changed', () => this.sync()));
		const known = metadataCache.on('resolved', () => {
			metadataCache.offref(known);
			this.sync();
		});
		this.registerEvent(known);
		this.registerEvent(workspace.on('layout-change', () => this.sync()));
		this.registerEvent(workspace.on('file-open', () => this.sync()));
		this.registerEvent(workspace.on('active-leaf-change', () => this.sync()));
		this.registerEvent(
			workspace.on('css-change', () => {
				this.drawnViews?.forget();
				this.tuneViews();
			}),
		);
	}

	override onunload(): void {
		this.active = false;
		this.clear();
		this.cancelTuning?.();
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
		for (const host of [...this.own.keys()]) this.release(host, false);
	}

	private rest(host: HTMLElement, pane: NotePane): void {
		pane.rest();
		this.resting.set(host, pane);
		// What was in a tab that has been closed since never comes back. Of the others the oldest go first.
		const closed = [...this.resting.keys()].filter((other) => !other.isConnected);
		const open = [...this.resting.keys()].filter((other) => other.isConnected);
		for (const other of [...closed, ...open.slice(0, -MAX_RESTING)]) {
			this.resting.get(other)?.remove();
			this.resting.delete(other);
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

	/** A pane for a note, which can be one that was there a moment ago. */
	private paneOf(host: HTMLElement): NotePane {
		const rested = this.resting.get(host);
		this.resting.delete(host);
		if (rested?.resume()) return rested;
		rested?.remove();
		return new NotePane(host);
	}

	/**
	 * Compares what is open with the rules. Cheap when nothing changed.
	 *
	 * `isLookNew` when the look of the window has been set again. It can hide the title bar of tabs, or put a gap between
	 * them: what a tab holds then has another size, while nothing that the app watches has changed.
	 */
	sync(isLookNew = false): void {
		if (!this.active) return;
		this.isLookNew ||= isLookNew;
		this.dress();
		this.tuneViews();
	}

	/** Brings the views that paint themselves up to date, once for everything that happens at the same time, and before any of it is painted. */
	private tuneViews(): void {
		if (this.cancelTuning) return;
		const tune = (): void => {
			this.cancelTuning?.();
			const views: View[] = [];
			this.app.workspace.iterateAllLeaves(({ view }) => {
				// In braces: the app stops at the first answer that is not empty.
				views.push(view);
			});
			(this.drawnViews ??= new DrawnViews(this.app.workspace.containerEl.ownerDocument.body)).update(views);
			const { isLookNew } = this;
			this.isLookNew = false;
			for (const view of views) {
				// The app does not document where a note keeps its editor. Without it the cursor comes as close to the edge as it always did.
				const { cm } = view instanceof MarkdownView ? (view.editor as { cm?: EditorView }) : {};
				if (cm) this.cursorRoom.set(cm, view.containerEl.classList.contains(PAGE_CLASS));
				// A graph or a canvas works out from its size where the pointer is. Notes look for themselves.
				else if (isLookNew) tellOfSize(view);
			}
		};
		// The window in use paints. The others can be covered by it, and then their frames do not come. That window can also be closed before its own does.
		const inUse = activeWindow;
		const frame = inUse.requestAnimationFrame(tune);
		const timer = window.setTimeout(tune, TUNE_AT_LAST_MS);
		this.cancelTuning = (): void => {
			this.cancelTuning = null;
			inUse.cancelAnimationFrame(frame);
			window.clearTimeout(timer);
		};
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
		// The glass of all notes stays around something that has none, such as the board of another plugin. A page with settings
		// of its own says by itself whether the sidebars have glass while it is there.
		const isTold = Array.from(wanted).some(([host, rule]) => rule !== forAll && this.isBesideSidebars(host) && host.isShown());
		const leading = (this.leader && wanted.get(this.leader)) ?? (forAll?.glass.sidebars && !isTold ? forAll : null);
		// While a wallpaper fills the window, the sidebars are part of that, and so are the notes in them.
		if (leading) for (const host of wanted.keys()) if (this.isInSidebar(host)) wanted.delete(host);
		// By the glass and not by the rule: a page whose dialog is open has a copy of what it shares with the others.
		const inWindow = new Set(Array.from(wanted).flatMap(([host, { glass }]) => (leading && isSameGlass(glass, leading.glass) && this.isBesideSidebars(host) ? [host] : [])));
		// One that will fill the window has nothing to draw while it is in the background.
		for (const [host, { glass }] of wanted) if (glass.sidebars && !inWindow.has(host) && this.isBesideSidebars(host) && !host.isShown()) wanted.delete(host);
		for (const [host, { pane }] of this.own) {
			// What was in a tab that is closed never comes back.
			if (!(wanted.has(host) && pane.isUsable)) this.release(host, host.isConnected);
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
			const own = this.own.get(host) ?? { pane: this.paneOf(host), picture: new GlassPicture(host, this.pictures, this.drawn), result: null };
			this.own.set(host, own);
			own.picture.show(this.lookOf(rule.glass, tone), [own.pane, own.pane.header]);
		}
		this.inWindow = [...inWindow].sort((a, b) => Number(b === this.leader) - Number(a === this.leader));
		if (!leading) return;
		const { containerEl } = this.app.workspace;
		this.window ??= this.restingWindow ?? new WindowPicture(this.windowFrame, containerEl, this.pictures, this.drawn, () => this.giveUp(this.inWindow), () => this.sync());
		this.restingWindow = null;
		this.window.fill(this.lookOf(leading.glass, tone), this.inWindow, this.inWindow.some((host) => this.own.has(host)));
	}

	/** Notes that lie on the glass of the window need none of their own any longer. They keep it until that is there. */
	private giveUp(hosts: readonly HTMLElement[]): void {
		for (const host of hosts) this.release(host, true);
	}

	/** Takes away the glass that a note has to itself. Where it `canRest`, its drawing is kept for the way back. */
	private release(host: HTMLElement, canRest: boolean): void {
		const own = this.own.get(host);
		if (!own) return;
		own.picture.pause();
		this.own.delete(host);
		if (canRest && own.pane.isUsable && own.pane.last) this.rest(host, own.pane);
		else own.pane.remove();
	}

	/** The page whose wallpaper fills the main window, if there is one on the screen that asks for it. */
	private leaderAmong(pages: ReadonlyMap<HTMLElement, PageRule>): HTMLElement | null {
		const asking = Array.from(pages).flatMap(([host, { glass }]) => (glass.sidebars && this.isBesideSidebars(host) && host.isShown() ? [host] : []));
		return leaderOf(asking, this.app.workspace.getMostRecentLeaf()?.view.containerEl ?? null, this.leader, (one, other) => isSameGlass(pages.get(one)?.glass, pages.get(other)?.glass));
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
	shownPlace(ruleId: string, withSidebars?: boolean): Place | null {
		// The glass of all notes stays in the window while something else is in front of them.
		const host = this.lastUsed(ruleId) ?? (ruleId === this.windowRule ? this.app.workspace.containerEl.querySelector<HTMLElement>('.mod-root') : null);
		if (!host) return null;
		const note = host.getBoundingClientRect();
		const fillsWindow = withSidebars ?? (ruleId === this.windowRule || this.inWindow.includes(host));
		if (!fillsWindow || !this.isBesideSidebars(host)) return alone({ width: host.clientWidth, height: host.clientHeight });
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
		return this.own.get(host)?.result ?? this.window?.resultFor(host) ?? null;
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

	imageMissing({ source, image }: PageGlass): boolean {
		return source === 'image' && image !== '' && this.isMissing(image);
	}

	/** Whether there is no file with this path in the vault. */
	isMissing(image: string): boolean {
		return this.urlOf(image) === null;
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
			const rule = path === null ? null : ruleFor(rules, path, factsOf(this.app, path));
			if (rule) pages.set(view.containerEl, rule);
		});
		return pages;
	}

	private lookOf(own: PageGlass, tone: PageTone): PaneLook {
		const glass = shownGlass(own, tone.dark);
		const picture = pictureSource(glass, this.imageUrl(glass), tone.dark);
		return { glass, tone, picture, fallback: { scene: glass.scene, dark: tone.dark } };
	}

	/** Whether pages are drawn for dark mode. */
	get isDark(): boolean {
		return this.state().tone?.dark ?? this.app.workspace.containerEl.ownerDocument.body.classList.contains('theme-dark');
	}

	private imageUrl(glass: PageGlass): string | null {
		return glass.source === 'image' && glass.image ? this.urlOf(glass.image) : null;
	}

	private urlOf(image: string): string | null {
		const file = this.app.vault.getFileByPath(normalizePath(image));
		return file ? this.app.vault.getResourcePath(file) : null;
	}

	private readonly drawn = (pane: GlassPane, result: BakeResult): void => {
		// The status bar holds no view, and it is drawn for every word that is written.
		if (pane.floats) return;
		this.tuneViews();
		// What lies around the notes has no say in what the dialog shows.
		if (!pane.leads) return;
		const own = this.own.get(pane.host);
		if (own?.pane === pane) own.result = result;
		for (const listener of this.listeners) listener();
	};
}
