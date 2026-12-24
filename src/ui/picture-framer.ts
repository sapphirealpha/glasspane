import { t } from '../i18n';
import { canMove, carryFocus, dragFocus, fillingColor, firstFocus, framePicture, placePicture, sizeOf, type Box, type Focus, type Framing, type Place } from '../pages/framing';
import type { PageFit } from '../settings/model';
import { rgbToHex } from '../style/color';

/** Room around the picture and the page in the view, px. */
const PADDING = 8;
/** How much is left of what lies beside the page and will not show. */
const CUT_OFF = 0.4;
/** How far inside the edge of the picture its outline runs, px. */
const OUTLINE_INSET = 3;
/** Percent for one press of an arrow key, and with Shift. */
const STEP = 1;
const LONG_STEP = 10;

interface Subject {
	image: HTMLImageElement;
	place: Place;
	framing: Framing;
}

/** Page, note and picture as they lie in the view, in its pixels. What is called the page here is all that the wallpaper fills. */
interface Layout {
	page: Box;
	note: Box;
	picture: Box;
}

/** A white line on a dark one, so that one of the two shows on any picture. */
function outline(paint: CanvasRenderingContext2D, { x, y, width, height }: Box, thickness: number, dashes: number[] = []): void {
	paint.setLineDash(dashes);
	for (const [line, color] of [
		[thickness * 2, 'rgb(0 0 0 / 45%)'],
		[thickness, '#fff'],
	] as const) {
		paint.lineWidth = line;
		paint.strokeStyle = color;
		paint.strokeRect(x, y, width, height);
	}
}

/**
 * A small view of the page with the wallpaper around it. Dragging moves the page over
 * a picture that covers it, and otherwise the picture on the page.
 */
export class PictureFramer {
	private readonly canvas: HTMLCanvasElement;
	private readonly observer: ResizeObserver;
	private subject: Subject | null = null;
	private drag: { pointer: number; x: number; y: number; focus: Focus } | null = null;
	/** What the view shows, so that it is only drawn when that has changed. */
	private drawn = '';

	constructor(
		parent: HTMLElement,
		private readonly onMove: (focus: Focus) => void,
	) {
		this.canvas = parent.createEl('canvas', { cls: 'gp-page-framer', attr: { tabindex: '0', role: 'slider', 'aria-valuemin': '0', 'aria-valuemax': '100' } });
		this.canvas.addEventListener('pointerdown', (event) => this.grab(event));
		this.canvas.addEventListener('pointermove', (event) => this.move(event));
		// Sent however a drag ends, also when the release of the button never arrives.
		this.canvas.addEventListener('lostpointercapture', ({ pointerId }) => {
			if (pointerId === this.drag?.pointer) this.drag = null;
		});
		this.canvas.addEventListener('keydown', (event) => this.press(event));
		// Its width follows the dialog, which is narrower in a small window.
		this.observer = new (parent.ownerDocument.defaultView ?? window).ResizeObserver(() => this.draw());
		this.observer.observe(this.canvas);
	}

	show(image: HTMLImageElement, place: Place, framing: Framing): void {
		this.subject = { image, place, framing };
		const { fit, focusX, focusY } = framing;
		const { frame } = place;
		const { width, height } = placePicture(sizeOf(image), frame, framing);
		const across = Math.abs(frame.width - width) >= Math.abs(frame.height - height);
		this.canvas.setAttrs({
			'aria-label': t(`pages.area.${fit}`),
			'aria-description': this.hint(),
			'aria-valuenow': String(Math.round(across ? focusX : focusY)),
			'aria-valuetext': t('pages.area.value', { x: Math.round(focusX), y: Math.round(focusY) }),
		});
		this.canvas.toggleClass('is-fixed', !this.canMove());
		this.draw();
	}

	/** Where the picture that shows lies before anyone has moved it. */
	start(fit: PageFit): Focus | null {
		return this.subject && firstFocus(sizeOf(this.subject.image), this.subject.place, fit);
	}

	/** Where it has to lie once the wallpaper fills something else, to be at the same place on the note. */
	carried(place: Place): Focus | null {
		return this.subject && carryFocus(sizeOf(this.subject.image), this.subject.framing, this.subject.place, place);
	}

	/** What can be done here. */
	hint(): string {
		return t(this.canMove() ? `pages.area.${this.subject?.framing.fit ?? 'cover'}.desc` : 'pages.area.fixed');
	}

	/** The color that the filling takes from the picture. */
	color(): string | null {
		if (!this.subject) return null;
		const { image, place, framing } = this.subject;
		const color = fillingColor(image, place.frame, framing);
		return color && rgbToHex(color);
	}

	remove(): void {
		this.observer.disconnect();
		this.canvas.remove();
	}

	private canMove(): boolean {
		return !this.subject || canMove(sizeOf(this.subject.image), this.subject.place.frame, this.subject.framing);
	}

	private layout({ image, place: { frame, note }, framing }: Subject): Layout {
		const box = placePicture(sizeOf(image), frame, framing);
		const { clientWidth, clientHeight } = this.canvas;
		const scale = Math.min((clientWidth - PADDING * 2) / Math.max(box.width, frame.width), (clientHeight - PADDING * 2) / Math.max(box.height, frame.height));
		// What is not dragged stays in the middle.
		const still = framing.fit === 'cover' ? box : { x: 0, y: 0, ...frame };
		const placed = ({ x, y, width, height }: Box): Box => ({
			x: clientWidth / 2 + (x - still.x - still.width / 2) * scale,
			y: clientHeight / 2 + (y - still.y - still.height / 2) * scale,
			width: width * scale,
			height: height * scale,
		});
		return { page: placed({ x: 0, y: 0, ...frame }), note: placed(note), picture: placed(box) };
	}

	private draw(): void {
		const { subject, canvas } = this;
		if (!subject || canvas.clientWidth <= PADDING * 2 || canvas.clientHeight <= PADDING * 2) return;
		const density = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
		const key = JSON.stringify([subject.image.src, subject.place, subject.framing, canvas.clientWidth, canvas.clientHeight, density]);
		if (key === this.drawn) return;
		this.drawn = key;
		canvas.width = Math.round(canvas.clientWidth * density);
		canvas.height = Math.round(canvas.clientHeight * density);
		const paint = canvas.getContext('2d');
		if (!paint) return;
		const { page, note, picture } = this.layout(subject);
		paint.scale(density, density);
		paint.imageSmoothingQuality = 'high';
		paint.globalAlpha = CUT_OFF;
		paint.drawImage(subject.image, picture.x, picture.y, picture.width, picture.height);
		paint.globalAlpha = 1;
		paint.drawImage(framePicture(subject.image, page.width * density, page.height * density, subject.framing), page.x, page.y, page.width, page.height);
		// The edges of a picture that shows whole melt into what lies beside it, and nobody could tell what there is to take hold of.
		if (subject.framing.fit === 'contain') {
			const [x, y] = [picture.x + OUTLINE_INSET, picture.y + OUTLINE_INSET];
			outline(paint, { x, y, width: picture.width - OUTLINE_INSET * 2, height: picture.height - OUTLINE_INSET * 2 }, 1.25, [5, 4]);
		}
		// In a window that the wallpaper fills, a picture can lie under a sidebar. So that this can be seen, the note has a line too.
		if (note.width < page.width) outline(paint, note, 1);
		outline(paint, page, 2);
	}

	private grab(event: PointerEvent): void {
		// A second finger does not take over.
		if (event.button !== 0 || !this.subject || this.drag || !this.canMove()) return;
		this.canvas.setPointerCapture(event.pointerId);
		this.drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, focus: this.subject.framing };
	}

	private move(event: PointerEvent): void {
		if (this.drag?.pointer !== event.pointerId) return;
		this.shift(this.drag.focus, event.clientX - this.drag.x, event.clientY - this.drag.y);
	}

	private shift(from: Focus, byX: number, byY: number): void {
		if (!this.subject) return;
		const { page, picture } = this.layout(this.subject);
		const { framing } = this.subject;
		const { focusX, focusY } = dragFocus(picture, page, framing.fit, from, byX, byY);
		if (focusX !== framing.focusX || focusY !== framing.focusY) this.onMove({ focusX, focusY });
	}

	private press(event: KeyboardEvent): void {
		const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [0, 0];
		if (!this.subject || (!x && !y) || !this.canMove()) return;
		// Otherwise the dialog would scroll.
		event.preventDefault();
		const { page, picture } = this.layout(this.subject);
		const step = (event.shiftKey ? LONG_STEP : STEP) / 100;
		this.shift(this.subject.framing, (x ?? 0) * step * Math.abs(page.width - picture.width), (y ?? 0) * step * Math.abs(page.height - picture.height));
	}
}
