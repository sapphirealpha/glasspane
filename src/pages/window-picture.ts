import { paintShadows, type BakeResult } from './bake';
import { BarPane, RibbonPane, SidebarPane, TabBarPane, type FramePane } from './frame-panes';
import type { Size } from './framing';
import { WINDOW_CLASS, type GlassPane, type PaneLook } from './glass-pane';
import { GlassPicture, type Laid, type Wallpaper } from './glass-picture';
import type { NotePane } from './note-pane';
import type { PictureStore } from './picture-store';

/** Room that the buttons of the window leave around their capsule, px. They reach into the corner, where a click has to find them, and their icons have it to spare. */
const BUTTONS_INSET = { top: 4, right: 6, bottom: 4, left: 6 } as const;
const BUTTONS_SPILL = { top: 0, right: 0, bottom: 4, left: 4 } as const;
/** The same for the status bar. styles.css gives it this much more padding. Other plugins ask how high it reaches, so the bar itself still ends at the edge of the window. */
const STATUS_INSET = { top: 0, right: 8, bottom: 7, left: 0 } as const;
const STATUS_SPILL = { top: 6, right: 0, bottom: 0, left: 12 } as const;

/** The wallpaper of a page behind the whole main window, with glass under everything that lies around the notes. */
export class WindowPicture extends GlassPicture {
	private readonly ground: HTMLElement;
	/** The wallpaper without any glass. It shows wherever no pane is, and the panes get their piece of it from here. */
	private readonly wall: HTMLCanvasElement;
	/** The shadows of all the glass, where themes leave room between the parts of the window. */
	private readonly shade: HTMLCanvasElement;
	/** What the wall shows, and how sharp. */
	private wallKey = '';
	private wallDensity = 0;
	private shadeKey = '';
	private readonly parts = new Map<HTMLElement, FramePane>();

	constructor(
		frame: HTMLElement,
		private readonly workspace: HTMLElement,
		pictures: PictureStore,
		onDrawn: (pane: GlassPane, result: BakeResult) => void,
	) {
		super(frame, pictures, onDrawn);
		this.ground = frame.createDiv({ cls: 'gp-page-ground', attr: { 'aria-hidden': 'true' } });
		this.wall = this.ground.createEl('canvas', { cls: 'gp-page-wall' });
		this.shade = this.ground.createEl('canvas', { cls: 'gp-page-wall' });
	}

	/** The first of the notes is the one whose colours the window has. */
	fill(look: PaneLook, notes: readonly NotePane[]): void {
		const parts = this.partsNow();
		this.show(look, [...notes, ...parts]);
		for (const part of parts) if (part instanceof SidebarPane) part.refresh();
	}

	override remove(): void {
		super.remove();
		for (const part of this.parts.values()) part.remove();
		this.parts.clear();
		this.ground.remove();
		this.frame.classList.remove(WINDOW_CLASS);
	}

	/** Sidebars and groups of tabs come and go. */
	private partsNow(): FramePane[] {
		const all = <T extends FramePane>(selector: string, make: (host: HTMLElement) => T, root: ParentNode = this.workspace): [HTMLElement, () => T][] =>
			Array.from(root.querySelectorAll<HTMLElement>(selector)).map((host) => [host, () => make(host)]);
		const wanted = new Map<HTMLElement, () => FramePane>([
			...all('.workspace-split.mod-sidedock', (host) => new SidebarPane(host, this.ground)),
			...all('.workspace-split.mod-root .workspace-tab-header-container', (host) => new TabBarPane(host, this.ground)),
			...all('.workspace-ribbon.mod-left, .workspace-ribbon.mod-primary', (host) => new RibbonPane(host, this.ground)),
			...all('.status-bar', (host) => new BarPane(host, STATUS_INSET, STATUS_SPILL), this.frame),
			// Only where they lie over the window. In a title bar of its own they have the ground of that.
			...all('.is-hidden-frameless .titlebar-button-container.mod-right', (host) => new BarPane(host, BUTTONS_INSET, BUTTONS_SPILL), this.frame.ownerDocument),
		]);
		for (const [host, part] of this.parts) {
			if (wanted.has(host) && part.isUsable) continue;
			part.remove();
			this.parts.delete(host);
		}
		return Array.from(wanted, ([host, make]) => {
			const part = this.parts.get(host) ?? make();
			this.parts.set(host, part);
			return part;
		});
	}

	private keyFor({ picture }: PaneLook): string {
		return JSON.stringify([picture, this.frame.clientWidth, this.frame.clientHeight]);
	}

	protected override async wallpaper(look: PaneLook, size: Size): Promise<Wallpaper | null> {
		// As long as the picture lies where it is, there is no need to read its file again for one more word in the status bar.
		if (this.wallKey === this.keyFor(look) && this.wall.width === size.width && this.wall.height === size.height) return { sheet: this.wall, isStandIn: false };
		return super.wallpaper(look, size);
	}

	protected override surround({ glass }: PaneLook, all: readonly Laid[]): void {
		const { clientWidth: width, clientHeight: height } = this.frame;
		const panels = all.flatMap(({ pane, layout }) => (pane.floats ? [] : layout.panels));
		const finish = { shadow: glass.shadow / 100, depth: glass.depth / 100 };
		const key = JSON.stringify([width, height, panels, finish]);
		if (key === this.shadeKey) return;
		this.shadeKey = key;
		paintShadows(this.shade, { width, height }, panels, finish);
	}

	protected override begin(look: PaneLook, { sheet, isStandIn }: Wallpaper, density: number): boolean {
		const isFirst = !this.frame.classList.contains(WINDOW_CLASS);
		this.frame.classList.add(WINDOW_CLASS);
		const key = isStandIn ? '' : this.keyFor(look);
		// The sharp one stays while something else is dragged.
		if (sheet === this.wall || (key !== '' && key === this.wallKey && this.wallDensity >= density)) return isFirst;
		this.wall.width = sheet.width;
		this.wall.height = sheet.height;
		// In main memory, because the panes read from it.
		this.wall.getContext('2d', { willReadFrequently: true })?.drawImage(sheet, 0, 0);
		this.wallKey = key;
		this.wallDensity = density;
		return isFirst;
	}
}
