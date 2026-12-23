import { Component, MarkdownView, normalizePath, type App, type TAbstractFile } from 'obsidian';
import type { PageGlass, PageRule } from '../settings/model';
import type { BakeResult } from './bake';
import { GlassPane, type PageTone, type PaneLook } from './glass-pane';
import { ruleFor } from './page-rules';
import { PictureStore, pictureSource } from './picture-store';

export interface PageState {
	rules: readonly PageRule[];
	/** Null while no glass should show at all. */
	tone: PageTone | null;
}

/** Puts glass behind every open note that has a rule, in every window, and takes it away again. */
export class PageGlassLayer extends Component {
	private readonly panes = new Map<HTMLElement, GlassPane>();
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
		for (const pane of this.panes.values()) pane.remove();
		this.panes.clear();
		this.results.clear();
		this.pictures.clear();
	}

	/** Compares what is open with the rules. Cheap when nothing changed. */
	sync(): void {
		if (!this.active) return;
		const { rules, tone } = this.state();
		const wanted = tone && rules.length > 0 ? this.openPages(rules) : new Map<HTMLElement, PageRule>();
		for (const [host, pane] of this.panes) {
			if (wanted.has(host) && pane.isUsable) continue;
			pane.remove();
			this.panes.delete(host);
			this.results.delete(host);
		}
		if (!tone) return;
		for (const [host, rule] of wanted) {
			let pane = this.panes.get(host);
			if (!pane) {
				pane = new GlassPane(host, this.pictures, (result) => this.drawn(host, result));
				this.panes.set(host, pane);
			}
			pane.update(this.lookOf(rule.glass, tone));
		}
	}

	/** The strongest veil among the open pages of a rule, in percent, or null while none is open. */
	shownOpacity(ruleId: string): number | null {
		const shown = this.resultsOf(ruleId).map(({ veil }) => Math.round(veil * 100));
		return shown.length > 0 ? Math.max(...shown) : null;
	}

	private resultsOf(ruleId: string): BakeResult[] {
		return Array.from(this.openPages(this.state().rules)).flatMap(([host, rule]) => {
			// A tab in the background is not drawn again, so what it last showed says nothing about the rule as it is now.
			const result = rule.id === ruleId && host.isShown() ? this.results.get(host) : undefined;
			return result ? [result] : [];
		});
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
			if (!(view instanceof MarkdownView) || !view.file) return;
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

	private drawn(host: HTMLElement, result: BakeResult): void {
		this.results.set(host, result);
		for (const listener of this.listeners) listener();
	}
}
