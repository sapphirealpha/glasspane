import { rgbToHex, type Rgb } from '../style/color';
import { OUTER_REACH, bezelOf, paintShadow, paintSheen, reliefFor, trace, type Dress, type GlassPanel, type Veil } from './bake';
import type { Box, Size } from './framing';
import { ROUND_AROUND } from './lens';

/**
 * Fits the glass of a pane to panels that have moved or have another size, without working out a single pixel.
 *
 * `bakeGlass` bends the wallpaper in every pixel of an edge. For the panes of a whole window that takes longer than
 * a frame lasts, so a window whose sidebar was dragged followed the pointer at a quarter to three quarters of its
 * usual pace. Most of a picture still holds when a panel moves, though. Its flat part shows the wallpaper as it lies
 * behind it, which a canvas draws in no time. Its bent edge looks the same wherever it lies, apart from what it bends.
 * So the flat part is drawn anew, and the edge is cut from the picture that was last worked out: the corners as they
 * are, and what lies between them as long as it is now. The edge then bends what lay behind it before. Nobody can tell
 * while it moves, and the real drawing follows when it rests.
 *
 * Around the panels the canvas stays clear. That is for a window, where the wallpaper lies behind all canvases, and
 * the shadows of all panels with it (`paintShadows`). The strip above a page lies on the canvas of that page as well,
 * so it is fitted only while that one is clear too (`GlassPicture.refit`).
 */

/** A corner can be cut from one that was this much shorter. Blown up any further, the line of light around the glass is a smear. */
const MOST_ENLARGED = 1.5;
/**
 * Where the edge of the old picture gives way to the flat part that is drawn anew, as shares of the width of the edge:
 * the middle of the way, and how soft it is. The outer half of an edge is all the old picture, which has the line of
 * light and most of the bend. The inner half bends the wallpaper hardly at all, and there the two run into each other.
 * Cut off where the edge ends, an edge that has moved would stand in the glass like the frame of a picture.
 */
const GIVES_WAY = { at: 0.725, soft: 0.1375 } as const;

/** A picture of a pane that was worked out, and where the panels lie on it. Where their glass is flat, there is nothing in it. */
export interface Original {
	picture: HTMLCanvasElement;
	/** Its pixels per CSS pixel. */
	density: number;
	/** Seen from its corner, CSS px. */
	panels: readonly GlassPanel[];
}

export interface RefitJob {
	from: Original;
	/** The wallpaper behind the whole window as the flat part of the glass shows it, however sharp. */
	ground: HTMLCanvasElement;
	/** How large that is in pixels of the canvas, and which part of it the canvas covers. */
	whole: Size;
	piece: Box;
	/** Canvas pixels per CSS pixel. */
	density: number;
	/** The panels as they lie now, seen from the corner of the canvas, CSS px. As many as in the old picture, in the same order. */
	panels: readonly GlassPanel[];
	/** The colours that the old picture has. */
	dress: Dress;
	/** What shows through holes in the wallpaper. */
	background: Rgb;
	/** As for `bakeGlass`. */
	isLoose: boolean;
}

/** A small panel can be all edge. */
function hasFlat(panel: GlassPanel): boolean {
	return panel.bezel < Math.min(panel.width, panel.height) / 2;
}

/**
 * A copy of a picture that was worked out, with the flat part of every panel taken out, softly. Null where no canvas is
 * to be had. `panels` as they lie in it, seen from its corner.
 */
export function edgesOf(picture: HTMLCanvasElement, density: number, panels: readonly GlassPanel[]): HTMLCanvasElement | null {
	const copy = createEl('canvas', { attr: { width: String(picture.width), height: String(picture.height) } });
	const paint = copy.getContext('2d');
	if (!paint) return null;
	paint.drawImage(picture, 0, 0);
	paint.globalCompositeOperation = 'destination-out';
	for (const panel of panels) {
		if (!hasFlat(panel)) continue;
		const bezel = bezelOf(panel);
		paint.filter = `blur(${bezel * GIVES_WAY.soft * density}px)`;
		paint.beginPath();
		trace(paint, panel, bezel * GIVES_WAY.at, density);
		paint.fill();
	}
	return copy;
}

/** How far from a corner of its box the edge of a panel is anything but a straight band, px. */
function cornerOf(panel: GlassPanel): number {
	return Math.max(bezelOf(panel), Math.min(panel.radius, panel.width / 2, panel.height / 2)) + 1;
}

/** One side of a panel: where it begins, how long it is and how long a corner is on it, in CSS px, and the pixels that a picture has to one of them. */
export interface Side {
	start: number;
	size: number;
	corner: number;
	density: number;
}

function sideOf(panel: GlassPanel, along: 'x' | 'y', density: number): Side {
	const size = along === 'x' ? panel.width : panel.height;
	return { start: panel[along], size, corner: Math.min(cornerOf(panel), size / 2), density };
}

/**
 * Whether the glass of these panels can be made from a picture of those, which has `was` pixels to one of CSS, on a
 * canvas with `density`: there are as many of the same kind, and none has grown from hardly more than its corners, as
 * the page of a note does that was dragged as low as the app lets it be. The corners would be blown up, and a picture
 * that is all corners has no edge to lay between them once they stand apart.
 */
export function fits(before: readonly GlassPanel[], now: readonly GlassPanel[], was = 1, density = was): boolean {
	return (
		before.length === now.length &&
		now.every((panel, index) => {
			const old = before[index];
			if (!old || old.capsule !== panel.capsule) return false;
			return (['x', 'y'] as const).every((along) => {
				const [from, to] = [sideOf(old, along, was), sideOf(panel, along, density)];
				return to.corner <= from.corner * MOST_ENLARGED && stretches(from, to).every(({ length, size }) => length >= 1 || size < 1);
			});
		})
	);
}

/** A stretch of the edge along one side: where it begins and how long it is in the old picture, and the same in the new one, in the pixels of each. */
export interface Stretch {
	from: number;
	length: number;
	to: number;
	size: number;
}

/**
 * The stretches along one side: the corner at its beginning, what lies between the corners, and the corner at its
 * end, each with the line that lies around the glass. All in whole pixels, and both corners as long as each other, so
 * that one which has only moved is copied dot for dot. A side that is as long as it was is one stretch. A panel that
 * is all corners has nothing in between, which can come out as a pixel less than nothing. And where there was nothing
 * it can come out as one pixel, for no other reason than that the side ends elsewhere between two pixels now: at 1.25
 * pixels to one of CSS a title that moves up or down is 52 or 53 of them high. The picture has nothing to lay into
 * that, and to draw the title anew for it would leave it blurred until the drag is over. So the side is one stretch
 * then as well, a pixel longer than it was.
 */
export function stretches(before: Side, now: Side): Stretch[] {
	const begins = ({ start, density }: Side): number => Math.round((start - OUTER_REACH) * density);
	const ends = ({ start, size, density }: Side): number => Math.round((start + size + OUTER_REACH) * density);
	const corner = ({ corner: long, density }: Side): number => Math.round((long + OUTER_REACH) * density);
	const [from, to, length, size] = [begins(before), begins(now), corner(before), corner(now)];
	const [between, room] = [ends(before) - from - length * 2, ends(now) - to - size * 2];
	if (length === size && (between === room || (between === 0 && room === 1))) return [{ from, length: ends(before) - from, to, size: ends(now) - to }];
	return [
		{ from, length, to, size },
		{ from: from + length, length: between, to: to + size, size: room },
		{ from: ends(before) - length, length, to: ends(now) - size, size },
	];
}

export function refitGlass(target: HTMLCanvasElement, job: RefitJob): void {
	const { from, piece, density, panels, dress } = job;
	target.width = piece.width;
	target.height = piece.height;
	const paint = target.getContext('2d');
	if (!paint) return;
	const capsules = panels.filter(({ capsule }) => capsule);
	const { sheen } = reliefFor(dress.finish, dress.page.relief);
	panels.forEach((panel, index) => {
		const before = from.panels[index];
		if (!before) return;
		// Also under a panel that is all edge by now: the copy of its old picture has a hole where that was flat.
		if (hasFlat(panel) || hasFlat(before)) paintFlat(paint, job, panel, dress.inks[capsules.indexOf(panel)] ?? dress.page, panel.capsule ? 0 : sheen);
		// Glass that floats has nothing around it but its shadow, which comes below.
		paintRim(paint, from, before, panel, density, job.isLoose ? 0 : OUTER_REACH);
	});
	if (!job.isLoose || dress.finish.shadow === 0) return;
	// Nothing lies behind glass that floats, so it has its shadows with it, under all else.
	paint.globalCompositeOperation = 'destination-over';
	for (const panel of panels) paintShadow(paint, panel, density, dress.finish);
}

/**
 * The bent edge, in parts of the old picture: four corners and the four stretches between them, or fewer where a side
 * is as long as it was. It lies on the flat part, and is clear where that shows. So all that the drawing has to be held
 * within is the outline of the panel, one shape with round corners, which the graphics card clips to for nothing. Four
 * outlines with the flat part left out of their middle in a frame halved the pace of a test that did nothing but draw
 * on canvases.
 */
function paintRim(paint: CanvasRenderingContext2D, { picture, density: was }: Original, before: GlassPanel, panel: GlassPanel, density: number, around: number): void {
	const across = stretches(sideOf(before, 'x', was), sideOf(panel, 'x', density));
	const down = stretches(sideOf(before, 'y', was), sideOf(panel, 'y', density));
	paint.save();
	paint.beginPath();
	// A picture that was cut out along a circle is held within that. Any other has the corners of the glass itself, which
	// reach further out than a circle does.
	trace(paint, around > 0 ? { ...panel, radius: Math.min(panel.radius, panel.width / 2, panel.height / 2) * ROUND_AROUND } : panel, -around, density);
	paint.clip();
	across.forEach((wide, column) => {
		down.forEach((high, row) => {
			// Between all four corners there is nothing in it.
			if ((across.length === 3 && down.length === 3 && column === 1 && row === 1) || Math.min(wide.length, wide.size, high.length, high.size) < 1) return;
			paint.drawImage(picture, wide.from, high.from, wide.length, high.length, wide.to, high.to, wide.size, high.size);
		});
	});
	paint.restore();
}

/** The flat part as `bakeGlass` draws it, but for the shadow and the light that the edges throw into it. Those reach no further than the edge is wide, where the old picture has them. */
function paintFlat(paint: CanvasRenderingContext2D, { ground, whole, piece, density, background }: RefitJob, panel: GlassPanel, veil: Veil, sheen: number): void {
	const { width, height } = paint.canvas;
	const [centerX, centerY] = [(panel.x + panel.width / 2) * density, (panel.y + panel.height / 2) * density];
	paint.save();
	paint.beginPath();
	trace(paint, panel, 0.5, density);
	paint.clip();
	paint.fillStyle = rgbToHex(background);
	paint.fillRect(0, 0, width, height);
	// Quick is good enough for a moment, and the wallpaper is hardly any larger here than it is.
	paint.imageSmoothingQuality = 'low';
	paint.save();
	paint.translate(centerX, centerY);
	paint.scale(panel.zoom, panel.zoom);
	paint.translate(-centerX, -centerY);
	paint.drawImage(ground, -piece.x, -piece.y, whole.width, whole.height);
	paint.restore();
	paint.globalAlpha = veil.strength;
	paint.fillStyle = rgbToHex(veil.color);
	paint.fillRect(0, 0, width, height);
	paint.globalAlpha = 1;
	if (sheen > 0) paintSheen(paint, panel, density, sheen);
	paint.restore();
}
