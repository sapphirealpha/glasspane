import { Component, MarkdownView, normalizePath, type App, type TAbstractFile } from 'obsidian';
import type { PageGlass, PageRule } from '../settings/model';
import type { BakeResult } from './bake';
import type { GlassPane, PageTone, PaneLook } from './glass-pane';
import { GlassPicture } from './glass-picture';
import type { Size } from './framing';
import { NotePane } from './note-pane';
import { ruleFor } from './page-rules';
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

/** Puts glass behind every open note that has a rule, in every window, and takes it away again. */
export class PageGlassLayer extends Component {
	private readonly panes = new Map<HTMLElement, NotePane>();
	/** The wallpapers of notes that have one to themselves. */
	private readonly own = new Map<HTMLElement, GlassPicture>();
	/** The one that fills the main window, and the note that it belongs to. */
	private window: WindowPicture | null = null;
	private leader: HTMLElement | null = null;
	private readonly pictures = new PictureStore();
	/** How every open page was drawn last. */
	private readonly results = new Map<HTMLElement, BakeResult>();
	private readonly listeners = new Set<() => void>();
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
		this.pictures.clear();
	}

	private clear(): void {
		this.window?.remove();
		this.window = null;
		this.leader = null;
		for (const picture of this.own.values()) picture.remove();
		for (const pane of this.panes.values()) pane.remove();
		this.own.clear();
		this.panes.clear();
		this.results.clear();
	}

	/** Compares what is open with the rules. Cheap when nothing changed. */
	sync(): void {
		if (!this.active) return;
		const { rules, tone } = this.state();
		if (!tone || rules.length === 0) {
			this.clear();
			return;
		}
		const wanted = this.openPages(rules);
		this.leader = this.leaderOf(wanted);
		const leading = this.leader && wanted.get(this.leader);
		// While a wallpaper fills the window, the sidebars are part of that, and so are the notes in them.
		if (leading) for (const host of wanted.keys()) if (this.isInSidebar(host)) wanted.delete(host);
		for (const [host, pane] of this.panes) {
			if (wanted.has(host) && pane.isUsable) continue;
			this.own.get(host)?.remove();
			this.own.delete(host);
			pane.remove();
			this.panes.delete(host);
			this.results.delete(host);
		}
		if (!leading) {
			this.window?.remove();
			this.window = null;
		}
		const inWindow: NotePane[] = [];
		for (const [host, rule] of wanted) {
			const pane = this.panes.get(host) ?? new NotePane(host);
			this.panes.set(host, pane);
			if (rule === leading && this.isBesideSidebars(host)) {
				// A page that joins the window keeps what it shows until that has been drawn.
				this.own.get(host)?.remove();
				this.own.delete(host);
				if (host === this.leader) inWindow.unshift(pane);
				else inWindow.push(pane);
				continue;
			}
			// One that will fill the window has nothing to draw while it is in the background.
			if (rule.glass.sidebars && this.isBesideSidebars(host) && !host.isShown()) continue;
			const picture = this.own.get(host) ?? new GlassPicture(host, this.pictures, this.drawn);
			this.own.set(host, picture);
			picture.show(this.lookOf(rule.glass, tone), [pane]);
		}
		if (!leading) return;
		const { containerEl } = this.app.workspace;
		this.window ??= new WindowPicture(containerEl.closest<HTMLElement>('.app-container') ?? containerEl, containerEl, this.pictures, this.drawn);
		this.window.fill(this.lookOf(leading.glass, tone), inWindow);
	}

	/**
	 * The page whose wallpaper fills the main window, if there is one on the screen that asks for it. Of several it is the
	 * one used last, and it stays the same while the note in use is one without.
	 */
	private leaderOf(pages: ReadonlyMap<HTMLElement, PageRule>): HTMLElement | null {
		const asking = Array.from(pages).flatMap(([host, { glass }]) => (glass.sidebars && this.isBesideSidebars(host) && host.isShown() ? [host] : []));
		const recent = this.app.workspace.getMostRecentLeaf()?.view.containerEl;
		return asking.find((host) => host === recent) ?? asking.find((host) => host === this.leader) ?? asking[0] ?? null;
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

	/** The size of what the wallpaper of a rule fills, or null while no page of it is open. Of several it is the one used last. */
	shownSize(ruleId: string): Size | null {
		const host = this.lastUsed(ruleId);
		if (!host) return null;
		const { clientWidth, clientHeight } = this.own.get(host)?.frame ?? this.window?.frame ?? host;
		return { width: clientWidth, height: clientHeight };
	}

	/** The colors of the text on the same page, or null while it is not drawn. */
	shownInks(ruleId: string): Pick<BakeResult, 'text' | 'heading' | 'legible' | 'deep' | 'sides'> | null {
		const host = this.lastUsed(ruleId);
		return (host && this.results.get(host)) ?? null;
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

	/** Without tabs in the background, which are not drawn again. What they last showed says nothing about the rule as it is now. */
	private shownPages(ruleId: string): HTMLElement[] {
		return Array.from(this.openPages(this.state().rules)).flatMap(([host, { id }]) => (id === ruleId && host.isShown() ? [host] : []));
	}

	private resultsOf(ruleId: string): BakeResult[] {
		return this.shownPages(ruleId).flatMap((host) => this.results.get(host) ?? []);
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
			if (!(view instanceof MarkdownView) || !view.file || isFloating(view.containerEl)) return;
			const rule = ruleFor(rules, view.file.path);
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

	private readonly drawn = ({ host }: GlassPane, result: BakeResult): void => {
		// What lies around the notes has no say in what the dialog shows.
		if (!this.panes.has(host)) return;
		this.results.set(host, result);
		for (const listener of this.listeners) listener();
	};
}
