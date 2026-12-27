import { frosted, paintShadows, sheet, type BakeResult, type Cast } from './bake';
import { BarPane, ChatPane, RibbonPane, SidebarPane, TabBarPane, type FramePane, type Sides } from './frame-panes';
import type { Size } from './framing';
import { rgbToHex, type Rgb } from '../style/color';
import { AWAY_CLASS, WINDOW_CLASS, type GlassPane, type PaneLook } from './glass-pane';
import { GlassPicture, type Laid, type Wallpaper } from './glass-picture';
import { GroupPane } from './group-pane';
import { moodOf, type Lead, type Mood } from './palette';
import type { PictureStore } from './picture-store';

/** Room that the buttons of the window leave around their capsule, px. They reach into the corner, where a click has to find them, and their icons have it to spare. They always lie on the bar of tabs, whose canvas has the rest of their shadow. */
const BUTTONS_INSET: Sides = { top: 4, right: 6, bottom: 4, left: 6 };
const BUTTONS_SPILL: Sides = { top: 0, right: 0, bottom: 4, left: 4 };
/** The same for the status bar, which floats over whatever is there. styles.css gives it this much more padding. Other plugins ask how high it reaches, so the bar itself still ends at the edge of the window. */
const STATUS_INSET: Sides = { top: 0, right: 8, bottom: 7, left: 0 };
const STATUS_SPILL: Sides = { top: 6, right: 0, bottom: 0, left: 12 };
/** How long the copy of the wall for glass that is fitted to another place is kept after it was last used. */
const THROUGH_KEPT_MS = 5000;

/**
 * What throws a shadow onto the sheet behind the panes: the panels of every pane, in their order. Glass that floats
 * has its shadow on its own canvas. The capsules above a page come with where their strip lies and where the note
 * does, because their shadows are not the same everywhere in it (`paintShadows`).
 */
export function castsOf(all: readonly Pick<Laid, 'pane' | 'layout'>[]): Cast[] {
	return all.flatMap(({ pane, layout }) => {
		if (pane.floats || layout.panels.length === 0) return [];
		const note = pane.under && all.find((other) => other.pane === pane.under)?.layout.area;
		return [{ panels: layout.panels, strip: note ? { within: layout.area, note } : null }];
	});
}

/** The same room for a bar that stands at the left edge of the window. The app has the status bar there in languages that are written from right to left. */
function turnedOver({ top, right, bottom, left }: Sides): Sides {
	return { top, right: left, bottom, left: right };
}

function statusBar(host: HTMLElement): BarPane {
	const isTurned = getComputedStyle(host).direction === 'rtl';
	return new BarPane(host, isTurned ? turnedOver(STATUS_INSET) : STATUS_INSET, isTurned ? turnedOver(STATUS_SPILL) : STATUS_SPILL, true);
}

/** The wallpaper of a page behind the whole main window, with glass under everything that lies around the notes. */
export class WindowPicture extends GlassPicture {
	protected override readonly isLarge = true;
	private readonly ground: HTMLElement;
	/** The wallpaper without any glass. It shows wherever no pane is, and the panes get their piece of it from here. */
	private readonly wall: HTMLCanvasElement;
	/** The shadows of the glass that does not float (`paintShadows`). The sheet shows where themes leave room between the parts of the window, and around the panels of glass that is fitted to its place. */
	private readonly shade: HTMLCanvasElement;
	/** What the wall shows, and how sharp. */
	private wallKey = '';
	private wallDensity = 0;
	/** The last copy of it in fewer pixels, for drafts. */
	private lesser: { key: string; sheet: HTMLCanvasElement } | null = null;
	/** What the flat part of the glass shows of it, for glass that is fitted to another place. Kept for a moment after it was last asked for: one drag is often followed by the next. */
	private through: { key: string; sheet: HTMLCanvasElement } | null = null;
	private throughTimer: number | null = null;
	private shadeKey = '';
	/** What the whole of it is like. */
	private mood: Mood | null = null;
	/** Whether the glass of the page was deep when there was last one. */
	private isDeep: boolean | null = null;
	/** The colours of text and links that one of the panes has found for a look, on glass that is `dark` or is not. A colour that the user has chosen has the same shade in the others. */
	private inks: { look: PaneLook; from: GlassPane; dark: boolean; text: Rgb; accent: Rgb } | null = null;
	private readonly parts = new Map<HTMLElement, FramePane>();
	/** A note keeps the glass of its own until this wallpaper is there. */
	private isAwaited = false;

	private readonly groups = new Map<HTMLElement, GroupPane>();
	/** Sees a new tab, another view in a tab, or a bar over the notes, before it is painted. The events of the app come a few frames later, and the ground of the theme would flash up. */
	private readonly growth: MutationObserver;

	constructor(
		frame: HTMLElement,
		private readonly workspace: HTMLElement,
		pictures: PictureStore,
		onDrawn: (pane: GlassPane, result: BakeResult) => void,
		/** Called right before the notes in the window lose whatever glass they had. */
		private readonly onTakeOver: () => void,
		/** Called when there is something new among the tabs. */
		onGrowth: () => void,
	) {
		super(frame, pictures, onDrawn);
		this.ground = frame.createDiv({ cls: 'gp-page-ground', attr: { 'aria-hidden': 'true' } });
		this.wall = this.ground.createEl('canvas', { cls: 'gp-page-wall' });
		this.shade = this.ground.createEl('canvas', { cls: 'gp-page-wall' });
		this.growth = new MutationObserver(onGrowth);
	}

	private get isOn(): boolean {
		return this.frame.classList.contains(WINDOW_CLASS);
	}

	/** The first of the notes is the one whose colours the window has. `canWait` says that some of them have glass of their own so far. */
	fill(look: PaneLook, notes: readonly HTMLElement[], canWait = false): void {
		const groups = this.groupsOf(notes);
		const parts = this.partsNow();
		this.show(look, [...groups.flatMap((group) => [group, group.header]), ...parts]);
		this.growth.disconnect();
		for (const { host } of groups) for (const element of [host, ...Array.from(host.children)]) this.growth.observe(element, { childList: true });
		// Other plugins put bars over the notes.
		for (const middle of Array.from(this.workspace.querySelectorAll('.workspace-split.mod-root'))) this.growth.observe(middle, { childList: true });
		this.isAwaited = this.isOn && canWait && !this.shows(look);
		if (this.isOn && !this.isAwaited) this.takeOver();
	}

	/** Lets go of all notes but these, and of what has left a sidebar. Someone else can give them glass then. */
	keepOnly(notes: ReadonlySet<HTMLElement>): void {
		for (const group of this.groups.values()) group.hold(group.pages.filter((note) => notes.has(note)));
		for (const part of this.parts.values()) if (part instanceof SidebarPane) part.refresh();
	}

	/** How the page was drawn that this note lies on. */
	resultFor(note: HTMLElement): BakeResult | null {
		return Array.from(this.groups.values()).find(({ pages }) => pages.includes(note))?.last ?? null;
	}

	private takeOver(): void {
		this.onTakeOver();
		for (const group of this.groups.values()) group.take();
	}

	/** Shows the ground, and has everything on it make room. Returns whether that was not so before. */
	private turnOn(): boolean {
		if (this.isOn) return false;
		this.frame.classList.add(WINDOW_CLASS);
		this.takeOver();
		return true;
	}

	/** Takes the glass off the window, but keeps the drawings for the way back. */
	rest(): void {
		this.pause();
		this.dropThrough();
		this.growth.disconnect();
		for (const pane of [...this.groups.values(), ...this.parts.values()]) pane.undress();
		for (const group of this.groups.values()) group.header.undress();
		this.frame.classList.remove(WINDOW_CLASS);
	}

	remove(): void {
		this.rest();
		for (const pane of [...this.groups.values(), ...this.parts.values()]) pane.remove();
		this.groups.clear();
		this.parts.clear();
		this.ground.remove();
	}

	/** The groups of tabs that these notes are in, the group of the first note first. One that has lost its last note keeps its glass for the next. */
	private groupsOf(notes: readonly HTMLElement[]): GroupPane[] {
		const holding = new Map<HTMLElement, HTMLElement[]>();
		for (const note of notes) {
			const host = note.closest<HTMLElement>('.workspace-tab-container');
			if (host) holding.set(host, [...(holding.get(host) ?? []), note]);
		}
		for (const [host, group] of this.groups) {
			if (group.isUsable && !host.closest('.mod-stacked')) continue;
			group.remove();
			this.groups.delete(host);
		}
		for (const host of holding.keys()) if (!this.groups.has(host)) this.groups.set(host, new GroupPane(host, this.ground));
		for (const [host, group] of this.groups) group.hold(holding.get(host) ?? []);
		return [...new Set([...holding.keys(), ...this.groups.keys()])].flatMap((host) => this.groups.get(host) ?? []);
	}

	/** Sidebars and groups of tabs come and go. */
	private partsNow(): FramePane[] {
		const all = <T extends FramePane>(selector: string, make: (host: HTMLElement) => T, root: ParentNode = this.workspace): [HTMLElement, () => T][] =>
			Array.from(root.querySelectorAll<HTMLElement>(selector)).map((host) => [host, () => make(host)]);
		const wanted = new Map<HTMLElement, () => FramePane>([
			...all('.workspace-split.mod-sidedock', (host) => new SidebarPane(host, this.ground)),
			...all('.workspace-split.mod-root .workspace-tab-header-container', (host) => new TabBarPane(host, this.ground)),
			...all('.workspace-ribbon.mod-left, .workspace-ribbon.mod-primary', (host) => new RibbonPane(host, this.ground)),
			...all('.status-bar', statusBar, this.frame),
			...all('.workspace-split.mod-root > .claudian-zen', (host) => new ChatPane(host)),
			// Only where they lie over the window. In a title bar of its own they have the ground of that.
			...all('.is-hidden-frameless .titlebar-button-container.mod-right', (host) => new BarPane(host, BUTTONS_INSET, BUTTONS_SPILL, false), this.frame.ownerDocument),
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

	/** Whether the wall shows the picture of this look, as large as the window is now. One that stands in for a picture never counts. */
	private shows(look: PaneLook): boolean {
		return this.wallKey === this.keyFor(look);
	}

	protected override async wallpaper(look: PaneLook, size: Size): Promise<Wallpaper | null> {
		// As long as the picture lies where it is, there is no need to read its file again for one more word in the status bar.
		if (!this.shows(look) || this.wall.width < size.width || this.wall.height < size.height) return super.wallpaper(look, size);
		return { sheet: this.wall.width === size.width && this.wall.height === size.height ? this.wall : this.lessOf(size), isStandIn: false };
	}

	/** The wall in fewer pixels. */
	private lessOf({ width, height }: Size): HTMLCanvasElement {
		const key = JSON.stringify([this.wallKey, this.wallDensity, width, height]);
		if (this.lesser?.key !== key) {
			const copy = sheet(width, height);
			copy.imageSmoothingQuality = 'high';
			copy.drawImage(this.wall, 0, 0, width, height);
			this.lesser = { key, sheet: copy.canvas };
		}
		return this.lesser.sheet;
	}

	protected override wallBehind(look: PaneLook): string | null {
		return this.shows(look) ? this.wallKey : null;
	}

	protected override wallThrough(look: PaneLook): HTMLCanvasElement | null {
		if (!this.shows(look)) return null;
		const { blur } = look.glass;
		const key = JSON.stringify([this.wallKey, this.wallDensity, blur, look.tone.background]);
		if (this.through?.key !== key) {
			this.dropThrough();
			// Clear glass shows the wall itself.
			const seen = blur === 0 ? this.wall : this.frostedWall(look);
			// Not in main memory like the wall. A canvas that draws from such a sheet has all of it sent over to the graphics
			// card, once for every panel in every frame, which takes longer than the drawing that this is to spare.
			const copy = createEl('canvas', { attr: { width: String(seen.width), height: String(seen.height) } });
			const paint = copy.getContext('2d');
			if (!paint) return null;
			paint.drawImage(seen, 0, 0);
			copy.addEventListener('contextlost', () => this.dropThrough());
			this.through = { key, sheet: copy };
		}
		if (this.throughTimer !== null) window.clearTimeout(this.throughTimer);
		this.throughTimer = window.setTimeout(() => this.dropThrough(), THROUGH_KEPT_MS);
		return this.through.sheet;
	}

	private dropThrough(): void {
		if (this.throughTimer !== null) window.clearTimeout(this.throughTimer);
		this.throughTimer = null;
		// Frees the pixels now instead of whenever the element is collected.
		if (this.through) [this.through.sheet.width, this.through.sheet.height] = [0, 0];
		this.through = null;
	}

	/** The wall as frosted glass shows it. */
	private frostedWall({ glass, tone }: PaneLook): HTMLCanvasElement {
		// No more than a pixel to one of CSS. What the blur leaves of the picture needs no more, and blurring takes its time.
		const density = Math.min(1, this.wallDensity);
		const flat = sheet((this.wall.width / this.wallDensity) * density, (this.wall.height / this.wallDensity) * density);
		const { width, height } = flat.canvas;
		flat.fillStyle = rgbToHex(tone.background);
		flat.fillRect(0, 0, width, height);
		flat.imageSmoothingQuality = 'high';
		flat.drawImage(this.wall, 0, 0, width, height);
		return frosted(flat.canvas, density, glass.blur);
	}

	protected override enter(look: PaneLook): void {
		if (this.shows(look)) this.turnOn();
	}

	protected override leadFor(pane: GlassPane, look: PaneLook): Lead | null {
		const { mood, inks } = this;
		if (!mood) return null;
		const { textColor, accentColor } = look.glass;
		// Without a colour of the user's own there is nothing that could come out in two shades.
		const hasOwn = textColor !== null || accentColor !== null;
		const own = hasOwn && inks?.look === look && pane !== this.leader(look) ? { text: textColor === null ? null : inks.text, accent: accentColor === null ? null : inks.accent, dark: inks.dark } : null;
		return { mood, dark: pane.leads ? null : this.isDeep, own };
	}

	/** The page that the others have their shade from. It goes on being that when another one gets in front of it in the list, or a click into the note beside it could change the whole window. */
	protected override leader(look: PaneLook): GlassPane | null {
		const pages = this.panes.filter(({ leads, canvas }) => leads && !canvas.classList.contains(AWAY_CLASS));
		return pages.find((page) => this.inks?.look === look && page === this.inks.from) ?? pages[0] ?? null;
	}

	protected override learn(pane: GlassPane, look: PaneLook, { deep, text, link }: BakeResult): void {
		const isLeader = pane === this.leader(look);
		if (isLeader) this.isDeep = deep;
		// While no page is there, the part that is drawn first has the say.
		if (isLeader || this.inks?.look !== look) this.inks = { look, from: pane, dark: deep, text, accent: link };
	}

	protected override surround({ glass }: PaneLook, all: readonly Laid[]): void {
		const { clientWidth: width, clientHeight: height } = this.frame;
		const casts = castsOf(all);
		const finish = { shadow: glass.shadow / 100, depth: glass.depth / 100 };
		const key = JSON.stringify([width, height, casts, finish]);
		if (key === this.shadeKey) return;
		this.shadeKey = key;
		paintShadows(this.shade, { width, height }, casts, finish);
	}

	protected override begin(look: PaneLook, { sheet: whole, isStandIn }: Wallpaper, density: number): boolean {
		const isFirst = this.turnOn() || this.isAwaited;
		if (this.isAwaited) this.takeOver();
		this.isAwaited = false;
		const key = isStandIn ? '' : this.keyFor(look);
		// The sharp one stays while something else is dragged.
		if (whole === this.wall || (key !== '' && key === this.wallKey && this.wallDensity >= density)) return isFirst;
		this.wall.width = whole.width;
		this.wall.height = whole.height;
		// In main memory, because the panes read from it.
		const paint = this.wall.getContext('2d', { willReadFrequently: true });
		paint?.drawImage(whole, 0, 0);
		const { width, height } = this.wall;
		// Not again when it only gets sharper. The last digits would differ, and all panes would have to be drawn at once for that.
		if (key === '' || key !== this.wallKey || !this.mood) this.mood = paint && moodOf(paint.getImageData(0, 0, width, height), [{ x: 0, y: 0, width, height }]);
		this.wallKey = key;
		this.wallDensity = density;
		this.lesser = null;
		this.dropThrough();
		return isFirst;
	}
}
