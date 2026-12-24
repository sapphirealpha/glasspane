import type { PageGlass } from '../settings/model';
import type { Box } from './framing';
import { LAYOUT_VARS, OPTION_CLASSES, PAGE_CLASS, placeOf } from './glass-pane';
import { HeaderPane, PagePane, layoutVars, optionsOf } from './page-pane';

/** The glass behind one open note that has a wallpaper to itself. Its canvas lies in the note, under the content, and moves with it. */
export class NotePane extends PagePane {
	readonly canvas: HTMLCanvasElement;
	readonly header: HeaderPane;
	private readonly doc: Document;
	private readonly backdrop: HTMLElement;
	/** It has taken everything off the note, and somebody else may have dressed that since. */
	private isAway = false;

	constructor(host: HTMLElement) {
		super(host);
		this.doc = host.ownerDocument;
		this.backdrop = host.createDiv({ cls: 'gp-page-backdrop', attr: { 'aria-hidden': 'true' } });
		this.canvas = this.backdrop.createEl('canvas');
		this.canvas.addEventListener('contextrestored', () => this.onLost?.());
		this.header = new HeaderPane(this, this.backdrop.createEl('canvas', { cls: 'gp-page-strip' }));
		host.classList.add(PAGE_CLASS);
	}

	get front(): HTMLElement {
		return this.host;
	}

	override get pages(): readonly HTMLElement[] {
		return [this.host];
	}

	/** False once the note was dragged to another window, which needs a new pane. */
	get isUsable(): boolean {
		return this.host.ownerDocument === this.doc && this.backdrop.parentElement === this.host;
	}

	prepare(glass: PageGlass): void {
		this.host.setCssProps(layoutVars(glass));
		const wanted = optionsOf(glass);
		for (const name of Object.values(OPTION_CLASSES)) this.host.classList.toggle(name, wanted.includes(name));
	}

	place(canvas: HTMLCanvasElement, area: Box): void {
		canvas.setCssProps(placeOf({ ...area, x: 0, y: 0 }));
	}

	/** Takes the glass off the note, but keeps the drawing for the way back. */
	rest(): void {
		if (this.isAway) return;
		for (const pane of [this, this.header]) {
			pane.keepPixels();
			pane.undress();
		}
		this.backdrop.remove();
		this.host.classList.remove(PAGE_CLASS, ...Object.values(OPTION_CLASSES));
		for (const name of LAYOUT_VARS) this.host.style.removeProperty(name);
		this.isAway = true;
	}

	protected override bleach(): void {
		if (!this.isAway) super.bleach();
	}

	/** False if the note has gone to another window meanwhile. */
	resume(): boolean {
		if (this.host.ownerDocument !== this.doc) return false;
		this.isAway = false;
		this.host.append(this.backdrop);
		this.host.classList.add(PAGE_CLASS);
		return true;
	}

	override remove(): void {
		this.rest();
		this.header.remove();
		super.remove();
	}
}
