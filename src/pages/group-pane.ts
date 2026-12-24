import type { PageGlass } from '../settings/model';
import type { BakeResult } from './bake';
import type { Box } from './framing';
import { LAYOUT_VARS, PAGE_CLASS, SHARED_CLASS, placeOf, type PaneLayout, type PaneLook } from './glass-pane';
import { HeaderPane, PagePane, layoutVars, optionsOf } from './page-pane';
import { Wearers } from './wearers';

/**
 * The page in a window that a wallpaper fills. It belongs to a group of tabs and not to a note: all notes in the
 * group that have this wallpaper lie on the same glass, so nothing has to be drawn when another one comes to the
 * front, and the wallpaper stands still. Its canvas lies behind the window.
 */
export class GroupPane extends PagePane {
	readonly canvas: HTMLCanvasElement;
	readonly header: HeaderPane;
	private notes: readonly HTMLElement[] = [];
	private readonly wearers = new Wearers();
	private glass: PageGlass | null = null;
	/** Where the page was when a note was last in front. While something else is, it stays there, as long as the group of tabs does. */
	private lastLayout: PaneLayout | null = null;
	private lastBox = '';

	/** `host` is the box that holds the tabs of the group. */
	constructor(host: HTMLElement, ground: HTMLElement) {
		super(host);
		this.canvas = ground.createEl('canvas');
		this.canvas.addEventListener('contextrestored', () => this.onLost?.());
		this.header = new HeaderPane(this, ground.createEl('canvas'));
	}

	get front(): HTMLElement | null {
		return this.notes.find((note) => note.isShown()) ?? null;
	}

	override get pages(): readonly HTMLElement[] {
		return this.notes;
	}

	get isUsable(): boolean {
		return this.host.isConnected && this.canvas.isConnected;
	}

	/** The notes that lie on it. New ones get its colours with `take`, and the others lose them at once. */
	hold(notes: readonly HTMLElement[]): void {
		this.notes = notes;
		this.wearers.keepOnly(notes);
	}

	prepare(glass: PageGlass): void {
		this.glass = glass;
	}

	/** The notes make room for the glass, and wear its colours if it is there. */
	take(): void {
		if (!this.glass) return;
		this.host.setCssProps(layoutVars(this.glass));
		this.wearers.wear([PAGE_CLASS, SHARED_CLASS, ...optionsOf(this.glass), ...this.drawn]);
		this.wearers.are(this.notes);
	}

	place(canvas: HTMLCanvasElement, area: Box): void {
		canvas.setCssProps(placeOf(area));
	}

	override measure(glass: PageGlass, origin: Pick<Box, 'x' | 'y'>): PaneLayout | null {
		const layout = super.measure(glass, origin);
		const { x, y, width, height } = this.host.getBoundingClientRect();
		const box = [x, y, width, height].join();
		if (layout) [this.lastLayout, this.lastBox] = [layout, box];
		return layout ?? (box === this.lastBox ? this.lastLayout : null);
	}

	protected override color(result: BakeResult, look: PaneLook, layout: PaneLayout): void {
		super.color(result, look, layout);
		this.place(this.canvas, layout.area);
		this.take();
	}

	protected override bleach(): void {
		super.bleach();
		this.wearers.leave();
		for (const name of LAYOUT_VARS) this.host.style.removeProperty(name);
	}

	override remove(): void {
		this.header.remove();
		super.remove();
		this.canvas.remove();
		this.header.canvas.remove();
	}
}
