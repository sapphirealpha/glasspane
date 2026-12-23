import type { PageGlass } from '../settings/model';
import type { BakeResult, GlassPanel } from './bake';
import type { Box } from './framing';
import { GlassPane, OPTION_CLASSES, PAGE_CLASS, PART_CLASS, SIDE_CLASS, boxOf, capsuleOn, panelOn, type PaneLayout, type PaneLook } from './glass-pane';

type Shapes = Pick<PaneLayout, 'panels' | 'capsules'>;
type Origin = Pick<Box, 'x' | 'y'>;

/** Capsules in a bar are this high, px, unless the bar is too low for that and a line of wallpaper above and below. */
const CAPSULE_HEIGHT = 32;
const LEAST_LINE = 2;
/** Buttons as close as this to each other share a capsule, px. */
const NEIGHBOURS = 14;
/** How much of its height a capsule bends the wallpaper on each side. */
const EDGE_SHARE = 0.28;
/** What a capsule has left and right of the icons that stand on it, px. */
const CAPSULE_ENDS = 6;
/** Padding of a bar from which on it keeps room for the buttons of the window, px. */
const RESERVED_FROM = 40;
/** What the capsule of the ribbon has above and below its icons, px. */
const RAIL_ENDS = 4;
/** The round corners of a sidebar are those of the page, but no rounder than this on something so narrow, px. */
const ROUNDEST_SIDE = 24;

function around(a: Box, b: Box): Box {
	const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
	return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** A capsule for a whole row of small text and icons. It bends the wallpaper only at its very edge, or lines of that would run through all of them. */
function rowOn(box: Box, glass: PageGlass): GlassPanel {
	const capsule = capsuleOn(box, glass);
	const share = Math.min(1, (Math.min(box.width, box.height) * EDGE_SHARE) / capsule.bezel);
	return { ...capsule, bezel: capsule.bezel * share, thickness: capsule.thickness * share };
}

/** A part of the window that is no note. */
export abstract class FramePane extends GlassPane {
	readonly canvas: HTMLCanvasElement;

	/** `place` is what the canvas lies in: something behind the whole window, so that nothing is added to what belongs to the app. */
	constructor(host: HTMLElement, place: HTMLElement) {
		super(host);
		this.canvas = place.createEl('canvas');
		this.canvas.addEventListener('contextrestored', () => this.onLost?.());
	}

	get isUsable(): boolean {
		return this.host.isConnected && this.canvas.isConnected;
	}

	prepare({ textShadow }: PageGlass): void {
		this.host.classList.toggle(OPTION_CLASSES.textShadow, textShadow);
	}

	watched(): Element[] {
		return [this.host, ...this.standing()];
	}

	measure(glass: PageGlass, origin: Origin): PaneLayout | null {
		let own = boxOf(this.host, origin);
		if (!own) return null;
		// The button above the ribbon belongs to that, and lies outside it.
		for (const element of this.standing()) {
			const box = boxOf(element, origin);
			if (box) own = around(own, box);
		}
		return { area: own, ...this.shapes(glass, own, origin) };
	}

	override wear(result: BakeResult, look: PaneLook, layout: PaneLayout): void {
		this.hang(layout.area);
		this.host.classList.add(PART_CLASS);
		super.wear(result, look, layout);
	}

	/** Puts the canvas where it belongs, seen from the corner of what it lies in. */
	protected hang({ x, y, width, height }: Box): void {
		this.canvas.setCssProps({ '--gp-page-x': `${x}px`, '--gp-page-y': `${y}px`, '--gp-page-width': `${width}px`, '--gp-page-height': `${height}px` });
	}

	override undress(): void {
		super.undress();
		this.host.classList.remove(PART_CLASS);
	}

	override remove(): void {
		super.remove();
		this.host.classList.remove(OPTION_CLASSES.textShadow);
		this.canvas.remove();
	}

	/** What stands on its glass, as far as that goes by it. */
	protected abstract standing(): HTMLElement[];

	/** The glass of a part that lies in this box. */
	protected abstract shapes(glass: PageGlass, own: Box, origin: Origin): Shapes;

	protected find(selectors: readonly string[]): HTMLElement[] {
		return selectors.flatMap((selector) => Array.from(this.host.querySelectorAll<HTMLElement>(selector)));
	}
}

/** What stands in a bar of tabs. */
const IN_TAB_BAR = ['.workspace-tab-header-container-inner', '.workspace-tab-header-new-tab', '.workspace-tab-header-tab-list', '.sidebar-toggle-button'];

/** Capsules in the middle of a bar of tabs, one for each group of neighbours. */
function capsulesIn(bar: HTMLElement, glass: PageGlass, origin: Origin): Shapes {
	const box = boxOf(bar, origin);
	if (!box) return { panels: [], capsules: [] };
	const { paddingLeft, paddingRight } = getComputedStyle(bar);
	const room = (padding: string): number => LEAST_LINE + (parseFloat(padding) > RESERVED_FROM ? parseFloat(padding) : 0);
	const [first, last] = [box.x + room(paddingLeft), box.x + box.width - room(paddingRight)];
	const groups: { box: Box; elements: HTMLElement[] }[] = [];
	const placed = Array.from(bar.querySelectorAll<HTMLElement>(IN_TAB_BAR.join())).flatMap((element) => {
		const own = boxOf(element, origin);
		return own ? [{ box: own, element }] : [];
	});
	for (const { box: own, element } of placed.sort((a, b) => a.box.x - b.box.x)) {
		const group = groups.at(-1);
		if (group && own.x - (group.box.x + group.box.width) <= NEIGHBOURS) {
			group.box = around(group.box, own);
			group.elements.push(element);
		} else groups.push({ box: own, elements: [element] });
	}
	const height = Math.min(CAPSULE_HEIGHT, box.height - LEAST_LINE * 2);
	return {
		panels: groups.map(({ box: own }) => {
			const [left, right] = [Math.max(first, own.x - CAPSULE_ENDS), Math.min(last, own.x + own.width + CAPSULE_ENDS)];
			return rowOn({ x: left, y: box.y + (box.height - height) / 2, width: Math.max(height, right - left), height }, glass);
		}),
		capsules: groups.map(({ elements }) => elements),
	};
}

/** The tabs above the notes, and the buttons beside them. */
export class TabBarPane extends FramePane {
	protected standing(): HTMLElement[] {
		return this.find(IN_TAB_BAR);
	}

	protected shapes(glass: PageGlass, _own: Box, origin: Origin): Shapes {
		return capsulesIn(this.host, glass, origin);
	}
}

/** The strip of icons at the edge of the window. */
export class RibbonPane extends FramePane {
	protected standing(): HTMLElement[] {
		return this.find(['.sidebar-toggle-button', '.side-dock-actions', '.side-dock-settings']);
	}

	protected shapes(glass: PageGlass, own: Box, origin: Origin): Shapes {
		const shapes: Shapes = { panels: [], capsules: [] };
		const width = Math.min(own.width - LEAST_LINE * 2, 36);
		// More icons than the window is high are cut off at its end, and so is their glass.
		const end = own.y + own.height - RAIL_ENDS;
		for (const element of this.standing()) {
			const box = boxOf(element, origin);
			if (!box) continue;
			// The button is as high as the bar of tabs beside it, and its capsule lies in one line with those.
			const height = Math.min(CAPSULE_HEIGHT, box.height - LEAST_LINE * 2);
			const isButton = element.matches('.sidebar-toggle-button');
			const [top, bottom] = isButton ? [box.y + (box.height - height) / 2, box.y + (box.height + height) / 2] : [box.y - RAIL_ENDS, Math.min(end, box.y + box.height + RAIL_ENDS)];
			if (bottom - top < CAPSULE_HEIGHT / 2) continue;
			shapes.panels.push(rowOn({ x: own.x + (own.width - width) / 2, y: top, width, height: bottom - top }, glass));
			shapes.capsules.push([element]);
		}
		return shapes;
	}
}

/** A sidebar: a panel for each of its groups of tabs, with their icons in a capsule above it, and the name of the vault in one below. */
export class SidebarPane extends FramePane {
	/** What lies in it wears the classes of a page. The colours come down to it from here. */
	private leaves: readonly HTMLElement[] = [];
	private worn: readonly string[] = [];

	override prepare(glass: PageGlass): void {
		super.prepare(glass);
		this.host.setCssProps({ '--gp-page-radius': `${roundness(glass)}px` });
	}

	override wear(result: BakeResult, look: PaneLook, layout: PaneLayout): void {
		super.wear(result, look, layout);
		const { cards, textShadow } = look.glass;
		this.worn = [PAGE_CLASS, SIDE_CLASS, ...(cards ? [OPTION_CLASSES.cards] : []), ...(textShadow ? [OPTION_CLASSES.textShadow] : []), ...this.drawn];
		this.refresh();
	}

	override undress(): void {
		super.undress();
		this.worn = [];
		this.refresh();
	}

	override remove(): void {
		super.remove();
		this.host.style.removeProperty('--gp-page-radius');
	}

	/** Tabs come and go in a sidebar without a new drawing. */
	refresh(): void {
		const now = this.worn.length > 0 ? this.find(['.workspace-leaf-content']) : [];
		for (const leaf of new Set([...this.leaves, ...now])) {
			const wanted = now.includes(leaf) ? this.worn : [];
			for (const name of Array.from(leaf.classList)) if (name.startsWith(PAGE_CLASS) && !wanted.includes(name)) leaf.classList.remove(name);
			leaf.classList.add(...wanted);
		}
		this.leaves = now;
	}

	protected standing(): HTMLElement[] {
		return this.find(['.workspace-tab-container', '.workspace-sidedock-vault-profile', ...IN_TAB_BAR]);
	}

	protected shapes(glass: PageGlass, own: Box, origin: Origin): Shapes {
		const shapes: Shapes = { panels: [], capsules: [] };
		for (const element of this.find(['.workspace-tab-container'])) {
			const box = boxOf(element, origin);
			if (box) shapes.panels.push(panelOn(box, glass, roundness(glass)));
		}
		// The name of the vault is as wide as what lies above it.
		const { x, width } = shapes.panels[0] ?? own;
		for (const bar of this.find(['.workspace-tab-header-container'])) {
			const { panels, capsules } = capsulesIn(bar, glass, origin);
			shapes.panels.push(...panels);
			shapes.capsules.push(...capsules);
		}
		for (const element of this.find(['.workspace-sidedock-vault-profile'])) {
			const box = boxOf(element, origin);
			if (!box) continue;
			const height = Math.min(CAPSULE_HEIGHT + LEAST_LINE * 2, box.height - LEAST_LINE * 2);
			shapes.panels.push(rowOn({ x, y: box.y + (box.height - height) / 2, width, height }, glass));
			shapes.capsules.push([element]);
		}
		return shapes;
	}
}

function roundness({ radius }: PageGlass): number {
	return Math.min(radius, ROUNDEST_SIDE);
}

/** Lengths at the four sides of a box, px. */
export type Sides = Readonly<Record<'top' | 'right' | 'bottom' | 'left', number>>;

/** A bar that floats over everything else and is one capsule: the status bar, or the buttons of the window. Its canvas lies in it, or a page would cover it. */
export class BarPane extends FramePane {
	override readonly floats = true;
	private readonly backdrop: HTMLElement;

	constructor(
		host: HTMLElement,
		/** Room between the edges of the bar and those of its capsule. */
		private readonly inset: Sides,
		/** How far its canvas reaches beyond the bar, for the shadow. No further than up to the glass of its neighbours, or it would cover that. */
		private readonly spill: Sides,
	) {
		const backdrop = host.createDiv({ cls: 'gp-page-backdrop', attr: { 'aria-hidden': 'true' } });
		super(host, backdrop);
		this.backdrop = backdrop;
	}

	override measure(glass: PageGlass, origin: Origin): PaneLayout | null {
		const layout = super.measure(glass, origin);
		if (!layout) return null;
		const { area } = layout;
		const { top, right, bottom, left } = this.spill;
		return { ...layout, area: { x: area.x - left, y: area.y - top, width: area.width + left + right, height: area.height + top + bottom } };
	}

	override remove(): void {
		super.remove();
		this.backdrop.remove();
	}

	protected override hang(area: Box): void {
		super.hang({ ...area, x: -this.spill.left, y: -this.spill.top });
	}

	protected standing(): HTMLElement[] {
		return [];
	}

	protected shapes(glass: PageGlass, own: Box): Shapes {
		const { top, right, bottom, left } = this.inset;
		const box = { x: own.x + left, y: own.y + top, width: own.width - left - right, height: own.height - top - bottom };
		if (box.width < box.height || box.height < 1) return { panels: [], capsules: [] };
		return { panels: [rowOn(box, glass)], capsules: [[this.host]] };
	}
}
