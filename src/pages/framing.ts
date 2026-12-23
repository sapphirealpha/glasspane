import type { PageFill, PageFit, PageGlass } from '../settings/model';
import { hexToRgb, rgbToHex, type Rgb } from '../style/color';
import { sheet, soften } from './bake';
import { smoothstep } from './lens';

/**
 * Lays a picture of the user's own on a page of another shape. Either it covers
 * the page, and something of it is cut off, or all of it shows, and what is left
 * of the page is filled with something that goes with the picture.
 */

export type Framing = Pick<PageGlass, 'fit' | 'zoom' | 'focusX' | 'focusY' | 'fill' | 'fillColor'>;
export type Focus = Pick<Framing, 'focusX' | 'focusY'>;

export interface Size {
	width: number;
	height: number;
}

export interface Box extends Size {
	x: number;
	y: number;
}

const SIDES = ['left', 'right', 'top', 'bottom'] as const;
export type Side = (typeof SIDES)[number];

/** A gap thinner than this, px, comes from rounding. */
const LEAST_GAP = 0.5;
/** Room to move something, as a share of the page. With less it would look as if nothing moved. */
const LEAST_ROOM = 0.02;
/** Share of the picture that counts as its edge, */
const EDGE = 0.02;
/** and how much of an edge has to be there, or the picture is a figure without a background that could go on beside it. */
const SOLID = 0.6;
/** One edge may be missing from end to end when at least this much of the others is there: that is a margin, or a picture that fades out. */
const REST = 0.8;
/** Points along an edge at which its colors are taken. */
const EDGE_POINTS = 96;
/** What stands in front of the background comes into a picture from below. So at the upper end of its sides a color counts this many times as much as at the lower one. */
const TOP_HEAVY = 3;
/** From this share on, the color that most of the upper or the lower edge is close to is taken for the background there. */
const CLEAR = 0.5;
/** How far apart two colors may be, in the 255 levels of a channel, to count as alike: for the group that most of an edge belongs to, and for the middle of that group. */
const ALIKE = { group: 110, middle: 40 } as const;
/** A color of the user's own that is this close to the one of the picture goes with it, and from the second on it does not. */
const GOES_WITH = [30, 90] as const;
/**
 * Length of the sheet on which the filling is drawn, px. All of it is so soft that this is enough. It is the same for
 * every page, so that a draft and the small view in the dialog have the colors of the finished drawing.
 */
const FILL_SIZE = 192;
/** Lengths as shares of the longer side of the page. How far the edge of the picture fades into what lies beside it, */
const SOFT_EDGE = { extend: 0.09, mirror: 0.09, color: 0.06 } as const;
/** but over no more than this share of the picture, and this many times the room that it leads into. */
const SOFT_SHARE = 0.3;
const SOFT_ROOM = 3;
/** An extended edge starts out this blurred, so that it still goes with the picture, */
const NEAR_BLUR = 0.05;
/** and ends up this blurred, or every bright spot on the edge would become a stripe across the page. */
const FAR_BLUR = 0.09;
const NEAR_REACH = 0.4;
const MIRROR_BLUR = 0.065;
/** Share of the picture that is turned over at its side. Above and below it is a small one, or the ground would come up in the sky. */
const TURNED = { beside: 1, above: 0.25 } as const;
const RAMP_STEPS = 8;
/** Side of the tile of grain, px, and how strong the grain is at most, in the 255 levels of a channel. */
const GRAIN_TILE = 128;
const GRAIN = 3;

export function sizeOf({ naturalWidth, naturalHeight }: HTMLImageElement): Size {
	return { width: naturalWidth, height: naturalHeight };
}

/**
 * Where the picture lies on the page. The focus is that of `background-position`:
 * at 0 the left edges of both lie on each other, at 100 the right ones, whichever
 * of the two is wider.
 */
export function placePicture(picture: Size, page: Size, { fit, zoom, focusX, focusY }: Omit<Framing, 'fill' | 'fillColor'>): Box {
	const [across, down] = [page.width / picture.width, page.height / picture.height];
	const scale = ((fit === 'cover' ? Math.max(across, down) : Math.min(across, down)) * zoom) / 100;
	const [width, height] = [picture.width * scale, picture.height * scale];
	return { x: ((page.width - width) * focusX) / 100, y: ((page.height - height) * focusY) / 100, width, height };
}

/** The sides of the page that the picture does not reach. */
export function openSides({ x, y, width, height }: Box, page: Size): Side[] {
	const gaps: [Side, number][] = [
		['left', x],
		['right', page.width - x - width],
		['top', y],
		['bottom', page.height - y - height],
	];
	return gaps.filter(([, gap]) => gap >= LEAST_GAP).map(([side]) => side);
}

/**
 * Where a picture lies until someone moves it. One that shows whole goes to the end
 * of the page and leaves the calm part to the text, which begins at the other end. Of
 * a portrait that is cut off the upper part shows, because that is where faces are.
 */
export function firstFocus(picture: Size, page: Size, fit: PageFit): Focus {
	const { width, height } = placePicture(picture, page, { fit, zoom: 100, focusX: 50, focusY: 50 });
	if (fit === 'contain') return { focusX: page.width - width >= LEAST_GAP ? 100 : 50, focusY: page.height - height >= LEAST_GAP ? 100 : 50 };
	return { focusX: 50, focusY: picture.height > picture.width && height - page.height >= LEAST_GAP ? 25 : 50 };
}

/** Whether there is room to move the picture, or the page over it. */
export function canMove(picture: Size, page: Size, framing: Omit<Framing, 'fill' | 'fillColor'>): boolean {
	const { width, height } = placePicture(picture, page, framing);
	return Math.abs(page.width - width) > page.width * LEAST_ROOM || Math.abs(page.height - height) > page.height * LEAST_ROOM;
}

/**
 * The focus after a drag of this length, in the units of `picture` and `page`. What
 * follows the pointer is the page over a picture that covers it, and otherwise the
 * picture, also where it has become larger than the page.
 */
export function dragFocus(picture: Size, page: Size, fit: PageFit, { focusX, focusY }: Focus, byX: number, byY: number): Focus {
	const moved = (focus: number, whole: number, part: number, by: number): number => {
		const room = whole - part;
		// Nobody would see it move, but once the picture is enlarged it would lie at one of its ends.
		if (Math.abs(room) <= whole * LEAST_ROOM) return focus;
		const wanted = focus + (by / (fit === 'cover' ? -room : room)) * 100;
		// A tenth of a percent is less than a pixel of the small view that this is dragged in.
		return Math.round(Math.min(100, Math.max(0, wanted)) * 10) / 10;
	};
	return { focusX: moved(focusX, page.width, picture.width, byX), focusY: moved(focusY, page.height, picture.height, byY) };
}

/**
 * The focus after a change of the way of showing: where the picture lay when that way
 * was left, if it was in use before, and otherwise its start on every axis on which
 * nobody has moved it. `from` and `to` are the starts of the two ways.
 */
export function switchFocus(now: Focus, from: Focus, to: Focus, left: Focus | null): Focus {
	if (left) return left;
	return { focusX: now.focusX === from.focusX ? to.focusX : now.focusX, focusY: now.focusY === from.focusY ? to.focusY : now.focusY };
}

function distance(one: Rgb, other: Rgb): number {
	return Math.hypot(one.r - other.r, one.g - other.g, one.b - other.b);
}

/** A color, and how much it counts. */
export interface Sample {
	color: Rgb;
	weight: number;
}

/** How much each of these counts for a color: less the further it is from it, and nothing from this distance on. */
function closeness(samples: readonly Sample[], to: Rgb, reach: number): number[] {
	return samples.map(({ color, weight }) => weight * Math.max(0, 1 - distance(to, color) / reach));
}

function sum(values: readonly number[]): number {
	return values.reduce((total, value) => total + value, 0);
}

/** The color that most of these are close to. A mean, or the middle value of each channel, can be one that none of them has. */
export function commonColor(samples: readonly Sample[]): Rgb | null {
	let [best, most]: [Rgb | null, number] = [null, 0];
	for (const { color } of samples) {
		const company = sum(closeness(samples, color, ALIKE.group));
		if (company > most) [best, most] = [color, company];
	}
	for (let round = 0; best && round < 4; round++) {
		const shares = closeness(samples, best, ALIKE.middle);
		const mean = (channel: keyof Rgb): number => sum(samples.map(({ color }, index) => color[channel] * (shares[index] ?? 0))) / sum(shares);
		best = { r: mean('r'), g: mean('g'), b: mean('b') };
	}
	return best;
}

/** The colors along one side of a picture, from the top or from the left. Null in holes. */
type Edge = readonly (Rgb | null)[];

/**
 * The solid colors that go with the sides of a picture. Left and right have the same
 * one, or the page would fall into three parts. Above and below each has its own: one
 * is the sky and the other the ground. Null for a figure that was cut out: what it has
 * at an edge is a part of the figure and no background.
 */
export function colorsBeside(edges: Record<Side, Edge>): Record<Side, Rgb> | null {
	const seen = (edge: Edge, weightAt = (_: number): number => 1): Sample[] => edge.flatMap((color, index) => (color ? [{ color, weight: weightAt(index / edge.length) }] : []));
	const [least = 0, next = 0] = SIDES.map((side) => seen(edges[side]).length / edges[side].length).sort((one, other) => one - other);
	if (least < SOLID && (least > 0 || next < REST)) return null;
	const topHeavy = (share: number): number => 1 - (1 - 1 / TOP_HEAVY) * share;
	const beside = commonColor([...seen(edges.left, topHeavy), ...seen(edges.right, topHeavy)]);
	const colorOf = (side: 'top' | 'bottom'): Rgb | null => {
		const own = seen(edges[side]);
		const color = commonColor(own);
		if (color && sum(closeness(own, color, ALIKE.group)) >= own.length * CLEAR) return color;
		// Hair or a tree reaches this edge and no color has most of it, or there is nothing there. Then the background is what shows in the corners.
		const corner = (edge: Edge): Sample[] => {
			const quarter = Math.ceil(edge.length / 4);
			return seen(side === 'top' ? edge.slice(0, quarter) : edge.slice(-quarter));
		};
		return commonColor([...own, ...corner(edges.left), ...corner(edges.right)]);
	};
	const [top, bottom] = [colorOf('top'), colorOf('bottom')];
	return beside && top && bottom && { left: beside, right: beside, top, bottom };
}

/** How well a color of the user's own goes with the one that the picture has there, from 0 to 1. */
export function kinship(own: Rgb, color: Rgb): number {
	return 1 - smoothstep(...GOES_WITH, distance(own, color));
}

/** How far the picture fades towards a side with this much room, when it is `length` long that way. */
export function fadeLength(fill: PageFill, page: Size, length: number, room: number): number {
	return Math.min(SOFT_EDGE[fill] * Math.max(page.width, page.height), length * SOFT_SHARE, room * SOFT_ROOM);
}

/** Where the picture ends on this side, which way leads away from it, how long it is that way, and how much room is left there. */
function edgeOf(side: Side, { x, y, width, height }: Box, page: Size): { at: number; away: -1 | 1; length: number; room: number } {
	switch (side) {
		case 'left':
			return { at: x, away: -1, length: width, room: x };
		case 'right':
			return { at: x + width, away: 1, length: width, room: page.width - x - width };
		case 'top':
			return { at: y, away: -1, length: height, room: y };
		case 'bottom':
			return { at: y + height, away: 1, length: height, room: page.height - y - height };
	}
}

function isUpright(side: Side): boolean {
	return side === 'left' || side === 'right';
}

/** The open part of the page on this side, and one pixel of the picture, so that no line stays open between the two. */
function roomBeside(side: Side, box: Box, page: Size): Box {
	const { at, away } = edgeOf(side, box, page);
	const [from, to] = away < 0 ? [0, at + 1] : [at - 1, isUpright(side) ? page.width : page.height];
	return isUpright(side) ? { x: from, y: box.y, width: to - from, height: box.height } : { x: box.x, y: from, width: box.width, height: to - from };
}

/** Leaves nothing of a sheet at `from` and beyond, and all of it from `to` on. */
function fade(paint: CanvasRenderingContext2D, side: Side, from: number, to: number): void {
	const ramp = isUpright(side) ? paint.createLinearGradient(from, 0, to, 0) : paint.createLinearGradient(0, from, 0, to);
	for (let step = 0; step <= RAMP_STEPS; step++) ramp.addColorStop(step / RAMP_STEPS, `rgb(0 0 0 / ${smoothstep(0, RAMP_STEPS, step)})`);
	paint.save();
	paint.globalCompositeOperation = 'destination-in';
	paint.fillStyle = ramp;
	paint.fillRect(0, 0, paint.canvas.width, paint.canvas.height);
	paint.restore();
}

/** This share of a picture along one of its sides, in its own pixels. */
function partAt(side: Side, { width, height }: Size, share: number): Box {
	const part = isUpright(side) ? { width: width * share, height } : { width, height: height * share };
	return { x: side === 'right' ? width - part.width : 0, y: side === 'bottom' ? height - part.height : 0, ...part };
}

/** Draws a part of a picture. All of it is drawn and the rest cut away, because an SVG without a size of its own says it has one that its parts do not go by. */
function drawPart(paint: CanvasRenderingContext2D, image: HTMLImageElement, part: Box, target: Box): void {
	const [across, down] = [target.width / part.width, target.height / part.height];
	const { width, height } = sizeOf(image);
	paint.save();
	paint.beginPath();
	paint.rect(target.x, target.y, target.width, target.height);
	paint.clip();
	paint.drawImage(image, target.x - part.x * across, target.y - part.y * down, width * across, height * down);
	paint.restore();
}

function edgeColors(image: HTMLImageElement, side: Side): Edge {
	const paint = isUpright(side) ? sheet(1, EDGE_POINTS) : sheet(EDGE_POINTS, 1);
	const { width, height } = paint.canvas;
	paint.imageSmoothingQuality = 'high';
	drawPart(paint, image, partAt(side, sizeOf(image), EDGE), { x: 0, y: 0, width, height });
	const { data } = paint.getImageData(0, 0, width, height);
	return Array.from({ length: EDGE_POINTS }, (_, index) => {
		const [r = 0, g = 0, b = 0, alpha = 0] = data.subarray(index * 4, index * 4 + 4);
		return alpha < 128 ? null : { r, g, b };
	});
}

/** Looking for them takes a few milliseconds, and they are the same wherever the picture lies. */
const backgrounds = new WeakMap<HTMLImageElement, Record<Side, Rgb> | null>();

/** The solid color for every side, or null for a picture without a background of its own. */
function backgroundOf(image: HTMLImageElement): Record<Side, Rgb> | null {
	const known = backgrounds.get(image);
	if (known !== undefined) return known;
	const [left, right, top, bottom] = [edgeColors(image, 'left'), edgeColors(image, 'right'), edgeColors(image, 'top'), edgeColors(image, 'bottom')];
	const found = colorsBeside({ left, right, top, bottom });
	backgrounds.set(image, found);
	return found;
}

/**
 * The color that the filling takes from the picture, at the side with more room. Asked
 * of the picture before it is enlarged, so that the answer stays the same when it
 * covers the page: this is the color that comes back with the room.
 */
export function fillingColor(image: HTMLImageElement, page: Size, framing: Framing): Rgb | null {
	const box = placePicture(sizeOf(image), page, { ...framing, zoom: 100 });
	const roomAt = (side: Side): number => edgeOf(side, box, page).room;
	const [side] = [...SIDES].sort((one, other) => roomAt(other) - roomAt(one));
	return (side && backgroundOf(image)?.[side]) ?? null;
}

/** Draws the last strip of this side out to the end of the page. */
function drawOut(paint: CanvasRenderingContext2D, image: HTMLImageElement, side: Side, box: Box, page: Size): void {
	drawPart(paint, image, partAt(side, sizeOf(image), EDGE), roomBeside(side, box, page));
}

/** Turns the picture over at this side, or the part of it that lies there, and draws that out to the end of the page. */
function turnOver(paint: CanvasRenderingContext2D, image: HTMLImageElement, side: Side, box: Box, page: Size): void {
	const { at, length, room } = edgeOf(side, box, page);
	const target = roomBeside(side, box, page);
	const share = Math.min(isUpright(side) ? TURNED.beside : TURNED.above, room / length);
	paint.save();
	if (isUpright(side)) {
		paint.translate(at * 2, 0);
		paint.scale(-1, 1);
		target.x = at * 2 - target.x - target.width;
	} else {
		paint.translate(0, at * 2);
		paint.scale(1, -1);
		target.y = at * 2 - target.y - target.height;
	}
	drawPart(paint, image, partAt(side, sizeOf(image), share), target);
	paint.restore();
}

/** The picture and what lies beside it, blurred, on a small sheet that is stretched over the page afterwards. */
function softGround(image: HTMLImageElement, box: Box, page: Size, sides: readonly Side[], fill: 'extend' | 'mirror'): HTMLCanvasElement {
	const small = FILL_SIZE / Math.max(page.width, page.height);
	const base = sheet(page.width * small, page.height * small);
	const { width, height } = base.canvas;
	const longer = Math.max(width, height);
	base.save();
	base.scale(width / page.width, height / page.height);
	base.drawImage(image, box.x, box.y, box.width, box.height);
	for (const side of sides) (fill === 'mirror' ? turnOver : drawOut)(base, image, side, box, page);
	base.restore();
	const blurred = (blur: number): HTMLCanvasElement => soften(base.canvas, blur * longer, 1).canvas;
	if (fill === 'mirror') return blurred(MIRROR_BLUR);
	const ground = sheet(width, height);
	ground.drawImage(blurred(FAR_BLUR), 0, 0, width, height);
	const close = blurred(NEAR_BLUR);
	for (const side of sides) {
		const near = sheet(width, height);
		near.drawImage(close, 0, 0, width, height);
		const { at, away } = edgeOf(side, box, page);
		const edge = at * (isUpright(side) ? width / page.width : height / page.height);
		fade(near, side, edge + away * NEAR_REACH * longer, edge);
		// Only on its own side of the picture. The other one has a layer of its own.
		if (sides.length > 1) fade(near, side, edge - away * NEAR_REACH * longer, edge);
		ground.drawImage(near.canvas, 0, 0);
	}
	return ground.canvas;
}

/**
 * Grain that nobody sees. It hides the steps between one level of a channel and
 * the next, which would otherwise show as lines in gradients as wide as these.
 * Always the same grain, so that it does not flicker while something is dragged.
 */
function grainFor(paint: CanvasRenderingContext2D): CanvasPattern | null {
	const tile = sheet(GRAIN_TILE, GRAIN_TILE);
	const grain = tile.createImageData(GRAIN_TILE, GRAIN_TILE);
	let seed = 1;
	for (let at = 0; at < grain.data.length; at += 4) {
		seed = (seed * 48271) % 0x7fffffff;
		grain.data.fill(seed & 1024 ? 255 : 0, at, at + 3);
		grain.data[at + 3] = (seed >> 12) % (GRAIN + 1);
	}
	tile.putImageData(grain, 0, 0);
	return paint.createPattern(tile.canvas, 'repeat');
}

/** The page as the picture gives it, before any glass. */
export function framePicture(image: HTMLImageElement, width: number, height: number, framing: Framing): HTMLCanvasElement {
	const paint = sheet(width, height);
	const page = { width: paint.canvas.width, height: paint.canvas.height };
	const box = placePicture(sizeOf(image), page, framing);
	const put = (on: CanvasRenderingContext2D): void => {
		on.imageSmoothingQuality = 'high';
		on.drawImage(image, box.x, box.y, box.width, box.height);
	};
	const { fill, fillColor } = framing;
	const own = fill === 'color' && fillColor !== null ? hexToRgb(fillColor) : null;
	const sides = openSides(box, page);
	// A picture without a background of its own ends in nothing, and there is nothing to go on with.
	const background = sides.length > 0 ? backgroundOf(image) : null;
	const ground = fill === 'color' || !background ? null : softGround(image, box, page, sides, fill);
	// All of this lies under the picture too and not only beside it, because it shows through round corners and other holes.
	const [first, last = first] = (own ? [own] : background ? sides.map((side) => background[side]) : []).map(rgbToHex);
	if (first && last) {
		// From the color above to the one below, where they are not the same.
		const ramp = paint.createLinearGradient(0, box.y, 0, box.y + box.height);
		ramp.addColorStop(0, first);
		ramp.addColorStop(1, last);
		paint.fillStyle = first === last ? first : ramp;
		paint.fillRect(0, 0, page.width, page.height);
	}
	if (ground) {
		paint.imageSmoothingQuality = 'high';
		paint.drawImage(ground, 0, 0, page.width, page.height);
	}
	const grain = ground && grainFor(paint);
	/** What is left for the picture alone. */
	const inner = { left: 0, right: page.width, top: 0, bottom: page.height };
	for (const side of background ? sides : []) {
		// A color of the user's own need not go with the picture. Then a soft edge between the two would look like a fault.
		const softness = own && background ? kinship(own, background[side]) : 1;
		if (softness === 0) continue;
		const { at, away, length, room } = edgeOf(side, box, page);
		const whole = at - away * softness * fadeLength(fill, page, length, room);
		// In whole pixels, or a line would show where this part of the page meets the next.
		inner[side] = away < 0 ? Math.ceil(whole) : Math.floor(whole);
		const [from, to] = away < 0 ? [0, inner[side]] : [inner[side], isUpright(side) ? page.width : page.height];
		const part: Box = isUpright(side) ? { x: from, y: 0, width: to - from, height: page.height } : { x: 0, y: from, width: page.width, height: to - from };
		if (grain) {
			paint.fillStyle = grain;
			paint.fillRect(part.x, part.y, part.width, part.height);
		}
		const edge = sheet(part.width, part.height);
		edge.translate(-part.x, -part.y);
		put(edge);
		edge.resetTransform();
		fade(edge, side, at - from, whole - from);
		paint.drawImage(edge.canvas, part.x, part.y);
	}
	paint.beginPath();
	paint.rect(inner.left, inner.top, inner.right - inner.left, inner.bottom - inner.top);
	paint.clip();
	put(paint);
	return paint.canvas;
}
