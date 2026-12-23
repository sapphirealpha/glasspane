import type { PageFill, PageFit, PageGlass } from '../settings/model';
import { hexToRgb, mix, rgbToHex, type Rgb } from '../style/color';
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
 * Length of the sheet for everything in the filling that is blurred, px. That is so soft that this is enough. It is the
 * same for every page, so that a draft and the small view in the dialog have the colors of the finished drawing.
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
/**
 * How far the colors along an edge go back and forth, in the 255 levels of a channel, without the finest detail and
 * without gradients. Up to the first of these it is a background, and from the second on something stands in front of it.
 */
const RESTLESS = [20, 80] as const;
const DETAIL = 0.04;
/** Up to this many levels from one point of an edge to the next are a gradient, like that of a sky towards the horizon. */
const GENTLE = 3;
/** What goes on beside a figure can come from the other side of the picture. It is taken for the background there too when it is this close to the color above the picture, */
const SAME = [30, 60] as const;
/** or when it shows on this share of the upper half of the edge itself. */
const SEEN = [0.04, 0.12] as const;
/** Up to this much room, as a share of the longer side of the page, an edge goes on as it is. A bar that short cannot be seen, but a thin line of background beside dark hair can. */
const ROOMY = [0.01, 0.05] as const;
/** Where an edge is this far from what goes on beside it, less and less of it shows there, and from the second on nothing. */
const STRANGE = [25, 90] as const;
/** This many times the blur around such a spot goes with it, or the soft rims of the spot would stay as two thin lines. */
const STRANGE_RIM = 1.5;
/** When this share of an edge is strange, the rest of it goes as well, from the second on completely. A few bits of it that go on alone would look like stains. */
const TOO_STRANGE = [0.2, 0.45] as const;
/** Colors along an extended edge. In between they go over into each other. */
const STOPS = 32;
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

/** Blurs the colors along an edge, by a share of its length. At the ends the last color goes on. */
export function smoothAlong(colors: readonly Rgb[], blur: number): Rgb[] {
	const spread = Math.max(blur * colors.length, 1e-3);
	const reach = Math.ceil(spread * 3);
	return colors.map((own, at) => {
		const total = { r: 0, g: 0, b: 0 };
		let weights = 0;
		for (let step = -reach; step <= reach; step++) {
			const { r, g, b } = colors[Math.min(colors.length - 1, Math.max(0, at + step))] ?? own;
			const weight = Math.exp(-((step / spread) ** 2) / 2);
			total.r += r * weight;
			total.g += g * weight;
			total.b += b * weight;
			weights += weight;
		}
		return { r: total.r / weights, g: total.g / weights, b: total.b / weights };
	});
}

/**
 * How far the colors along an edge go back and forth, apart from gradients. On the left
 * and on the right a picture can have a horizon, so the largest step does not count
 * there. Above and below there is no reason for such a step in a background.
 */
export function restlessness(edge: readonly Rgb[], hasHorizon: boolean): number {
	const soft = smoothAlong(edge, DETAIL);
	let [way, step, largest] = [0, 0, 0];
	soft.forEach((color, index) => {
		const steep = Math.max(0, distance(color, soft[index - 1] ?? color) - GENTLE);
		step = steep > 0 ? step + steep : 0;
		largest = Math.max(largest, step);
		way += steep;
	});
	return hasHorizon ? way - largest : way;
}

/**
 * How sure it is, from 0 to 1, that this color lies behind what stands at the left or at
 * the right edge of a picture: the picture has it above, or it shows in the upper half of
 * that edge. Otherwise a wall or a person at one side would color the sky at the other.
 */
function liesBehind(color: Rgb, edge: readonly Rgb[], above: Rgb): number {
	const upper = edge.slice(0, Math.ceil(edge.length / 2));
	const seen = upper.filter((own) => distance(own, color) < SAME[0]).length / upper.length;
	return Math.max(1 - smoothstep(...SAME, distance(color, above)), smoothstep(...SEEN, seen));
}

/**
 * The colors that go on beside a picture, at the points of each of its sides. They are
 * those of its edge, unless something that stands in front of the background reaches
 * that edge: hair or a hand would become bars across the page. Then it is what lies
 * behind. On the left and on the right that is a mixture of what both have at the same
 * height, in which the one that is more like the solid color has the greater weight.
 * Above and below it is the solid color.
 */
export function beyondEdges(edges: Record<Side, readonly Rgb[]>, colors: Record<Side, Rgb>): Record<Side, Rgb[]> {
	const behind = edges.left.map((left, index) => {
		const right = edges.right[index] ?? left;
		const [one, other] = [distance(left, colors.left) ** 2 + 1, distance(right, colors.left) ** 2 + 1];
		return mix(left, right, other / (one + other));
	});
	const goOn = (side: Side): Rgb[] => {
		const inFront = smoothstep(...RESTLESS, restlessness(edges[side], isUpright(side)));
		const share = isUpright(side) ? inFront * liesBehind(colors[side], edges[side], colors.top) : inFront;
		return edges[side].map((own, index) => mix((isUpright(side) && behind[index]) || colors[side], own, share));
	};
	return { left: goOn('left'), right: goOn('right'), top: goOn('top'), bottom: goOn('bottom') };
}

/** How much of an edge may show beside the picture, at each of its points, next to what goes on there. A strange spot takes this share of the edge around it along. */
export function familiarity(edge: readonly Rgb[], beyond: readonly Rgb[], around: number): number[] {
	const shown = edge.map((color, index) => 1 - smoothstep(...STRANGE, distance(color, beyond[index] ?? color)));
	const rest = 1 - smoothstep(...TOO_STRANGE, 1 - sum(shown) / shown.length);
	const reach = Math.round(around * edge.length);
	const least = shown.map((_, index) => Math.min(...shown.slice(Math.max(0, index - reach), index + reach + 1)));
	return smoothAlong(least.map((share) => ({ r: share, g: share, b: share })), around / 2).map(({ r }) => r * rest);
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

/** What a picture has at its sides, and what goes on there when it does not fill the page. */
interface Background {
	/** The solid color for each side. */
	colors: Record<Side, Rgb>;
	/** The colors along each side, without holes, */
	edges: Record<Side, readonly Rgb[]>;
	/** and those that go on beside it. */
	beyond: Record<Side, readonly Rgb[]>;
}

/** Looking for it takes a few milliseconds, and it is the same wherever the picture lies. */
const backgrounds = new WeakMap<HTMLImageElement, Background | null>();

/** Null for a picture without a background of its own. */
function backgroundOf(image: HTMLImageElement): Background | null {
	const known = backgrounds.get(image);
	if (known !== undefined) return known;
	const seen = { left: edgeColors(image, 'left'), right: edgeColors(image, 'right'), top: edgeColors(image, 'top'), bottom: edgeColors(image, 'bottom') };
	const colors = colorsBeside(seen);
	let found: Background | null = null;
	if (colors) {
		const whole = (side: Side): Rgb[] => seen[side].map((color) => color ?? colors[side]);
		const edges = { left: whole('left'), right: whole('right'), top: whole('top'), bottom: whole('bottom') };
		found = { colors, edges, beyond: beyondEdges(edges, colors) };
	}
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
	return (side && backgroundOf(image)?.colors[side]) ?? null;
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
function softGround(image: HTMLImageElement, box: Box, page: Size, sides: readonly Side[], draw: typeof drawOut, blur: number): CanvasRenderingContext2D {
	const small = FILL_SIZE / Math.max(page.width, page.height);
	const base = sheet(page.width * small, page.height * small);
	const { width, height } = base.canvas;
	base.scale(width / page.width, height / page.height);
	base.drawImage(image, box.x, box.y, box.width, box.height);
	for (const side of sides) draw(base, image, side, box, page);
	const ground = sheet(width, height);
	ground.imageSmoothingQuality = 'high';
	ground.drawImage(soften(base.canvas, blur * FILL_SIZE, 1).canvas, 0, 0, width, height);
	return ground;
}

/** These colors, one after the other from the top of the picture to its lower end, or from its left to its right. */
function rampOver(paint: CanvasRenderingContext2D, upright: boolean, { x, y, width, height }: Box, colors: readonly Rgb[]): CanvasGradient {
	const ramp = upright ? paint.createLinearGradient(0, y, 0, y + height) : paint.createLinearGradient(x, 0, x + width, 0);
	const last = Math.min(STOPS, colors.length) - 1;
	for (let stop = 0; stop <= last; stop++) {
		const color = colors[Math.round((stop / last) * (colors.length - 1))];
		if (color) ramp.addColorStop(stop / last, rgbToHex(color));
	}
	return ramp;
}

/**
 * Lets the background of the picture go on at its open sides. Close to the picture it
 * is its own edge that goes on, a little blurred, so that a horizon runs through. But
 * where something in front of the background reaches the edge, the picture fades into
 * the background alone.
 */
function drawBeyond(paint: CanvasRenderingContext2D, image: HTMLImageElement, box: Box, page: Size, sides: readonly Side[], { edges, beyond }: Background): void {
	const longer = Math.max(page.width, page.height);
	const parts = sides.map((side) => {
		const { at, away, length, room } = edgeOf(side, box, page);
		const inShares = (blur: number): number => (blur * longer) / (isUpright(side) ? box.height : box.width);
		const borrowed = smoothstep(...ROOMY, room / longer);
		const far = smoothAlong(beyond[side].map((color, index) => mix(color, edges[side][index] ?? color, borrowed)), inShares(FAR_BLUR));
		const shown = familiarity(smoothAlong(edges[side], inShares(NEAR_BLUR)), far, inShares(NEAR_BLUR) * STRANGE_RIM);
		return { side, at, away, end: at - away * length, far, shown };
	});
	// Two open sides go over into each other under the picture. A picture that is not solid everywhere would show a line where they met.
	for (const { side, at, end, far } of parts) {
		const layer = sheet(page.width, page.height);
		layer.fillStyle = rampOver(layer, isUpright(side), box, far);
		layer.fillRect(0, 0, page.width, page.height);
		if (side !== sides[0]) fade(layer, side, end, at);
		paint.drawImage(layer.canvas, 0, 0);
	}
	const near = softGround(image, box, page, sides, drawOut, NEAR_BLUR);
	const { width, height } = near.canvas;
	const pixels = near.getImageData(0, 0, width, height);
	for (let index = 0; index < width * height; index++) {
		const x = (((index % width) + 0.5) / width) * page.width;
		const y = ((Math.floor(index / width) + 0.5) / height) * page.height;
		let share = 0;
		for (const { side, at, away, end, shown } of parts) {
			const across = isUpright(side) ? x : y;
			const point = Math.floor((isUpright(side) ? (y - box.y) / box.height : (x - box.x) / box.width) * EDGE_POINTS);
			const weight = parts.length > 1 ? smoothstep(end * away, at * away, across * away) : 1;
			share += weight * (shown[Math.min(EDGE_POINTS - 1, Math.max(0, point))] ?? 1) * (1 - smoothstep(0, NEAR_REACH * longer, (across - at) * away));
		}
		pixels.data[index * 4 + 3] = (pixels.data[index * 4 + 3] ?? 0) * share;
	}
	near.putImageData(pixels, 0, 0);
	paint.imageSmoothingQuality = 'high';
	paint.drawImage(near.canvas, 0, 0, page.width, page.height);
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
	// All of this lies under the picture too and not only beside it, because it shows through round corners and other holes.
	if (background && fill === 'extend') drawBeyond(paint, image, box, page, sides, background);
	else {
		const [first, last = first] = own ? [own] : background ? sides.map((side) => background.colors[side]) : [];
		if (first && last) {
			// From the color above to the one below, where they are not the same.
			paint.fillStyle = distance(first, last) < 1 ? rgbToHex(first) : rampOver(paint, true, box, [first, last]);
			paint.fillRect(0, 0, page.width, page.height);
		}
		if (background && fill === 'mirror') {
			paint.imageSmoothingQuality = 'high';
			paint.drawImage(softGround(image, box, page, sides, turnOver, MIRROR_BLUR).canvas, 0, 0, page.width, page.height);
		}
	}
	const grain = background && fill !== 'color' ? grainFor(paint) : null;
	/** What is left for the picture alone. */
	const inner = { left: 0, right: page.width, top: 0, bottom: page.height };
	for (const side of background ? sides : []) {
		// A color of the user's own need not go with the picture. Then a soft edge between the two would look like a fault.
		const softness = own && background ? kinship(own, background.colors[side]) : 1;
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
