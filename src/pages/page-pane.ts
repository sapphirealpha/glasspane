import type { PageGlass } from '../settings/model';
import type { BakeResult, GlassPanel } from './bake';
import type { Box } from './framing';
import { GlassPane, OPTION_CLASSES, boxOf, capsuleOn, panelOn, type PaneLayout, type PaneLook } from './glass-pane';

type Origin = Pick<Box, 'x' | 'y'>;

/** How far the dark line around a panel reaches, px. */
const EDGE = 2;
/** Header parts that get a capsule each. */
const CAPSULES = ['.view-header-nav-buttons', '.view-header-title-container', '.view-actions'] as const;

/** Where the parts of a note lie, seen from `origin`. */
interface NoteLayout {
	area: Box;
	/** Null for a note that is folded down to nothing. */
	page: GlassPanel | null;
	capsules: { panel: GlassPanel; element: HTMLElement }[];
}

/** Null for a note in the background, which has no size. */
function layOutNote(note: HTMLElement, glass: PageGlass, origin: Origin): NoteLayout | null {
	const own = note.getBoundingClientRect();
	if (own.width < 1 || own.height < 1) return null;
	const area = { x: own.x - origin.x, y: own.y - origin.y, width: own.width, height: own.height };
	// Seen from the note, so that a header that was pulled up beyond it does not count.
	const find = (selector: string): { element: HTMLElement; box: Box } | null => {
		const element = note.querySelector<HTMLElement>(selector);
		const box = boxOf(element, own);
		return element && box && { element, box: { ...box, x: box.x + area.x, y: box.y + area.y } };
	};
	const content = find('.view-content')?.box;
	if (!content) return { area, page: null, capsules: [] };
	const header = find('.view-header')?.box;
	const top = header && !glass.capsules ? Math.min(header.y, content.y) : content.y;
	return {
		area,
		page: panelOn({ ...content, y: top, height: content.y + content.height - top }, glass, glass.radius),
		capsules: (header && glass.capsules ? CAPSULES : []).flatMap((selector) => {
			const part = find(selector);
			return part ? [{ element: part.element, panel: capsuleOn(part.box, glass) }] : [];
		}),
	};
}

/** The classes for what the user has chosen for the layout of a page. */
export function optionsOf(glass: PageGlass): string[] {
	return Object.entries(OPTION_CLASSES).flatMap(([option, name]) => (glass[option as keyof typeof OPTION_CLASSES] ? [name] : []));
}

export function layoutVars({ margin, radius }: PageGlass): Record<'--gp-page-margin' | '--gp-page-radius', string> {
	return { '--gp-page-margin': `${margin}px`, '--gp-page-radius': `${radius}px` };
}

/** The large panel under a note. What stands above it has a pane of its own, because that changes with every note, and the panel does not. */
export abstract class PagePane extends GlassPane {
	override readonly leads = true;
	abstract readonly header: HeaderPane;

	/** The note that is on the screen. */
	abstract get front(): HTMLElement | null;

	/** Puts a canvas where it belongs, seen from the corner of what it lies in. */
	abstract place(canvas: HTMLCanvasElement, area: Box): void;

	watched(): Element[] {
		const { front, host } = this;
		return [...new Set([host, ...(front ? [front, ...parts(front, '.view-content', '.view-header')] : [])])];
	}

	measure(glass: PageGlass, origin: Origin): PaneLayout | null {
		const laid = this.front && layOutNote(this.front, glass, origin);
		if (!laid) return null;
		const { area, page } = laid;
		return page ? { area, open: { ...area, y: page.y, height: area.y + area.height - page.y }, panels: [page], capsules: [] } : { area, panels: [], capsules: [] };
	}
}

function parts(note: HTMLElement, ...selectors: string[]): HTMLElement[] {
	return selectors.flatMap((selector) => note.querySelector<HTMLElement>(selector) ?? []);
}

/** The strip above a page: its title and its buttons, which can stand on capsules. */
export class HeaderPane extends GlassPane {
	constructor(
		override readonly under: PagePane,
		readonly canvas: HTMLCanvasElement,
	) {
		super(under.host);
		canvas.addEventListener('contextrestored', () => this.onLost?.());
	}

	get isUsable(): boolean {
		return this.under.isUsable;
	}

	prepare(): void {}

	watched(): Element[] {
		return this.under.front ? parts(this.under.front, ...CAPSULES) : [];
	}

	measure(glass: PageGlass, origin: Origin): PaneLayout | null {
		const laid = this.under.front && layOutNote(this.under.front, glass, origin);
		if (!laid?.page) return null;
		// It ends where the edge of the page begins.
		const area = { ...laid.area, height: laid.page.y - EDGE - laid.area.y };
		return area.height < 1 ? null : { area, panels: laid.capsules.map(({ panel }) => panel), capsules: laid.capsules.map(({ element }) => [element]) };
	}

	/** The note has the colours of the page already. */
	protected override color(_result: BakeResult, _look: PaneLook, { area }: PaneLayout): void {
		this.under.place(this.canvas, area);
	}

	protected override bleach(): void {}
}
