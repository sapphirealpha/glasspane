import type { PageGlass } from '../settings/model';
import type { Box } from './framing';
import { GlassPane, LAYOUT_VARS, OPTION_CLASSES, PAGE_CLASS, boxOf, capsuleOn, panelOn, type PaneLayout } from './glass-pane';

/** Header parts that get a capsule each. */
const CAPSULES = ['.view-header-nav-buttons', '.view-header-title-container', '.view-actions'] as const;

/** The glass behind one open note. Its canvas lies in the note, under the content, and moves with it. */
export class NotePane extends GlassPane {
	readonly canvas: HTMLCanvasElement;
	private readonly doc: Document;
	private readonly backdrop: HTMLElement;

	constructor(host: HTMLElement) {
		super(host);
		this.doc = host.ownerDocument;
		this.backdrop = host.createDiv({ cls: 'gp-page-backdrop', attr: { 'aria-hidden': 'true' } });
		this.canvas = this.backdrop.createEl('canvas');
		this.canvas.addEventListener('contextrestored', () => this.onLost?.());
		host.classList.add(PAGE_CLASS);
	}

	/** False once the note was dragged to another window, which needs a new pane. */
	get isUsable(): boolean {
		return this.host.ownerDocument === this.doc && this.backdrop.parentElement === this.host;
	}

	prepare(glass: PageGlass): void {
		this.host.setCssProps({ '--gp-page-margin': `${glass.margin}px`, '--gp-page-radius': `${glass.radius}px` });
		for (const [option, name] of Object.entries(OPTION_CLASSES)) this.host.classList.toggle(name, glass[option as keyof typeof OPTION_CLASSES]);
	}

	watched(): Element[] {
		return [this.host, ...['.view-content', ...CAPSULES].flatMap((selector) => this.host.querySelector(selector) ?? [])];
	}

	measure(glass: PageGlass, origin: Pick<Box, 'x' | 'y'>): PaneLayout | null {
		const own = this.host.getBoundingClientRect();
		// Tabs in the background have no size.
		if (own.width < 1 || own.height < 1) return null;
		const area = { x: own.x - origin.x, y: own.y - origin.y, width: own.width, height: own.height };
		const within = (selector: string): Box | null => {
			const box = boxOf(this.host.querySelector(selector), own);
			return box && { ...box, x: box.x + area.x, y: box.y + area.y };
		};
		const content = within('.view-content');
		if (!content) return { area, panels: [], capsules: [] };
		const header = within('.view-header');
		if (!glass.capsules) {
			const top = header ? Math.min(header.y, content.y) : content.y;
			return { area, panels: [panelOn({ ...content, y: top, height: content.y + content.height - top }, glass, glass.radius)], capsules: [] };
		}
		const layout: PaneLayout = { area, panels: [panelOn(content, glass, glass.radius)], capsules: [] };
		for (const selector of header ? CAPSULES : []) {
			const [element, box] = [this.host.querySelector<HTMLElement>(selector), within(selector)];
			if (!element || !box) continue;
			layout.panels.push(capsuleOn(box, glass));
			layout.capsules.push([element]);
		}
		return layout;
	}

	override remove(): void {
		super.remove();
		this.backdrop.remove();
		this.host.classList.remove(PAGE_CLASS, ...Object.values(OPTION_CLASSES));
		for (const name of LAYOUT_VARS) this.host.style.removeProperty(name);
	}
}
