import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OUTER_REACH, bezelOf, paintShadows, type BakeResult, type Dress, type GlassPanel } from '../src/pages/bake';
import type { Box } from '../src/pages/framing';
import { GlassPane, capsuleOn, panelOn, type PaneLayout, type PaneLook } from '../src/pages/glass-pane';
import { GlassPicture, isBehind, waitsForHand, type Laid, type Wallpaper } from '../src/pages/glass-picture';
import { ROUND_AROUND } from '../src/pages/lens';
import type { PictureStore } from '../src/pages/picture-store';
import { edgesOf, fits, refitGlass, stretches, type RefitJob, type Side } from '../src/pages/refit';
import { WindowPicture } from '../src/pages/window-picture';
import { defaultPageGlass } from '../src/settings/model';

/** Glass that is fitted to another place while something is dragged: what is cut from the old picture, and what is drawn anew. */

const GLASS = { ...defaultPageGlass(), refraction: 100, depth: 75 };
const page = (x: number, y: number, width: number, height: number): GlassPanel => panelOn({ x, y, width, height }, GLASS, 30);
const capsule = (x: number, y: number, width: number, height = 32): GlassPanel => capsuleOn({ x, y, width, height }, GLASS);

/** A canvas that writes down what is done to it. */
interface Call {
	name: string;
	args: unknown[];
	/** What the drawing was held within at that moment: the outlines of every `clip` that is in force. */
	within: number[][];
	alpha: number;
	fill: unknown;
	mode: string;
}

function recorder(width = 0, height = 0): { canvas: HTMLCanvasElement; calls: Call[]; named: (name: string) => Call[] } {
	const calls: Call[] = [];
	const state = { alpha: 1, fill: '#000' as unknown, mode: 'source-over', path: [] as number[][], clips: [] as number[][] };
	const stack: (typeof state)[] = [];
	const note = (name: string, args: unknown[]): void => void calls.push({ name, args, within: [...state.clips], alpha: state.alpha, fill: state.fill, mode: state.mode });
	const canvas = { width, height } as HTMLCanvasElement;
	const paint = {
		canvas,
		save: () => void stack.push({ ...state, path: [...state.path], clips: [...state.clips] }),
		restore: () => void Object.assign(state, stack.pop()),
		beginPath: () => void (state.path = []),
		roundRect: (...args: number[]) => void state.path.push(args),
		rect: (...args: number[]) => void state.path.push(args),
		clip: () => void state.clips.push(...state.path),
		fill: (...args: unknown[]) => note('fill', [...state.path, ...args]),
		fillRect: (...args: unknown[]) => note('fillRect', args),
		clearRect: (...args: unknown[]) => note('clearRect', args),
		drawImage: (...args: unknown[]) => note('drawImage', args),
		translate: (...args: unknown[]) => note('translate', args),
		scale: (...args: unknown[]) => note('scale', args),
		createLinearGradient: (...args: number[]) => {
			note('gradient', args);
			return { addColorStop: (...stop: unknown[]) => note('stop', stop) };
		},
		set globalAlpha(value: number) {
			state.alpha = value;
		},
		set fillStyle(value: unknown) {
			state.fill = value;
		},
		set globalCompositeOperation(value: string) {
			state.mode = value;
		},
		set filter(value: string) {
			note('filter', [value]);
		},
	};
	Object.assign(canvas, { getContext: () => paint });
	return { canvas, calls, named: (name) => calls.filter((call) => call.name === name) };
}

const FINISH = { shadow: 0.65, depth: 0.75, highlight: 0.9, dark: true };
const PAGE_VEIL = { color: { r: 10, g: 20, b: 60 }, strength: 0.12, relief: 1 };
const CAPSULE_VEIL = { color: { r: 200, g: 210, b: 250 }, strength: 0.4 };
const dress = (capsules: number): Dress => ({ finish: FINISH, page: PAGE_VEIL, inks: Array.from({ length: capsules }, () => CAPSULE_VEIL) }) as unknown as Dress;

function job(before: GlassPanel[], now: GlassPanel[], more: Partial<RefitJob> = {}): RefitJob & { seen: ReturnType<typeof recorder>; old: HTMLCanvasElement; wall: HTMLCanvasElement } {
	const [old, wall] = [recorder(900, 800).canvas, recorder(1536, 832).canvas];
	const seen = recorder();
	return {
		from: { picture: old, density: 1, panels: before },
		ground: wall,
		whole: { width: 1536, height: 832 },
		piece: { x: 344, y: 40, width: 900, height: 800 },
		density: 1,
		panels: now,
		dress: dress(now.filter((panel) => panel.capsule).length),
		background: { r: 30, g: 30, b: 46 },
		isLoose: false,
		...more,
		seen,
		old,
		wall,
	};
}

const side = (start: number, size: number, corner: number, density = 1): Side => ({ start, size, corner, density });

void test('a side that is as long as it was is copied in one piece, dot for dot, wherever it lies now', () => {
	for (const [from, to] of [[18, 18], [18, 140.4], [18.6, 7.2]] as const) {
		const parts = stretches(side(from, 860, 35), side(to, 860, 35));
		assert.equal(parts.length, 1);
		const [whole] = parts;
		assert.ok(whole);
		assert.equal(whole.length, whole.size, 'nothing is stretched');
		assert.ok(Number.isInteger(whole.from) && Number.isInteger(whole.to) && Number.isInteger(whole.length));
		// With the line that lies around the glass on both sides.
		assert.ok(Math.abs(whole.from - (from - OUTER_REACH)) <= 0.5 && Math.abs(whole.to - (to - OUTER_REACH)) <= 0.5);
		assert.ok(Math.abs(whole.length - (860 + OUTER_REACH * 2)) <= 1);
	}
});

void test('a side of another length keeps its corners as they are, and only what lies between them is stretched', () => {
	const parts = stretches(side(18, 860, 35), side(140, 738, 35));
	assert.equal(parts.length, 3);
	const [first, between, last] = parts;
	assert.ok(first && between && last);
	assert.deepEqual([first.length, first.size, last.length, last.size], [37, 37, 37, 37]);
	assert.equal(first.from + first.length, between.from, 'the parts of the old picture meet');
	assert.equal(between.from + between.length, last.from);
	assert.equal(first.to + first.size, between.to, 'and so do those of the new one');
	assert.equal(between.to + between.size, last.to);
	assert.deepEqual([between.length, between.size], [860 + 4 - 74, 738 + 4 - 74]);
	// The corner at the end stays where the end is.
	assert.equal(last.to + last.size, Math.round(140 + 738 + OUTER_REACH));
	for (const part of parts) assert.ok(Object.values(part).every(Number.isInteger));
});

void test('a picture of other sharpness is cut in its own pixels', () => {
	const [first, between, last] = stretches(side(18, 860, 35, 0.5), side(18, 900, 35, 1.25));
	assert.ok(first && between && last);
	assert.deepEqual([first.from, first.length], [8, Math.round(37 * 0.5)]);
	assert.deepEqual([first.to, first.size], [20, Math.round(37 * 1.25)]);
	assert.equal(last.from + last.length, Math.round((18 + 860 + 2) * 0.5));
	assert.equal(last.to + last.size, Math.round((18 + 900 + 2) * 1.25));
});

void test('a panel that is all corners has nothing in between', () => {
	const parts = stretches(side(100, 32, 16), side(100, 40, 20));
	assert.equal(parts.length, 3);
	assert.ok((parts[1]?.length ?? 1) <= 0 && (parts[1]?.size ?? 1) <= 0);
	// A title is 38 px high, which comes out as 52 or as 53 pixels at 1.25 to one, all depending on where it lies. Between
	// its corners there is nothing in the one case and one pixel in the other. It is the same title, in one piece.
	const at = (start: number): Side => side(start, 38, 19, 1.25);
	assert.deepEqual(stretches(at(17.6), at(18)), [{ from: 20, length: 52, to: 20, size: 53 }]);
	assert.deepEqual(stretches(at(18), at(17.6)).map(({ length, size }) => [length, size]), [[26, 26], [1, 0], [26, 26]]);
	// Two pixels more are more than that.
	assert.equal(stretches(side(100, 32, 16), side(100, 34, 16)).length, 3);
});

void test('glass can be fitted where there are as many panels of the same kind, and none has grown from next to nothing', () => {
	const sidebar = [page(8, 8, 284, 800), capsule(60, 4, 160)];
	assert.equal(fits(sidebar, [page(8, 8, 404, 800), capsule(60, 4, 280)]), true, 'wider');
	assert.equal(fits(sidebar, [page(8, 8, 40, 800), capsule(60, 4, 40)]), true, 'narrower, down to hardly anything');
	// Narrower than it is high, a capsule has its round ends above and below, and a straight stretch between them at both
	// sides. The old picture has nothing to lay there.
	assert.equal(fits(sidebar, [page(8, 8, 40, 800), capsule(60, 4, 20)]), false);
	assert.equal(fits(sidebar, [page(300, 90, 284, 800), capsule(400, 4, 160)]), true, 'elsewhere');
	assert.equal(fits(sidebar, [page(8, 8, 404, 800)]), false, 'a capsule has gone');
	assert.equal(fits(sidebar, [page(8, 8, 404, 800), page(60, 4, 160, 32)]), false, 'a capsule is a page now');
	assert.equal(fits([], []), true, 'a strip without any glass');
	// The page of a note that was dragged low, twenty pixels high in its picture. Its corners would be blown up to twice their size.
	assert.equal(fits([page(8, 8, 800, 20)], [page(8, 8, 800, 284)]), false);
	// At sixty its corners are nearly whole. But they are all that there is, with no edge to lay between them.
	assert.equal(fits([page(8, 8, 800, 60)], [page(8, 8, 800, 284)]), false);
	assert.equal(fits([page(8, 8, 800, 71)], [page(8, 8, 800, 284)]), true, 'with one pixel of edge between its corners, it will do');
	// A title that moves up or down can come out a pixel higher than it was, and nothing about it has grown.
	assert.equal(fits([capsule(18, 17.6, 153, 38)], [capsule(18, 18, 153, 38)], 1.25), true);
	// Whether there is one depends on the pixels of the picture. A draft with half as many has none there.
	assert.equal(fits([page(8, 8, 71, 800)], [page(8, 8, 284, 800)], 0.5), false);
	assert.equal(fits([page(8, 8, 71, 800)], [page(8, 8, 284, 800)], 2, 1.25), true);
	// It is the picture that has to have the edge, however few pixels the canvas has: a window that has gone to a screen of a smaller scale.
	assert.equal(fits([page(8, 8, 71, 800)], [page(8, 8, 284, 800)], 1.25, 0.5), true);
	assert.equal(fits([capsule(0, 0, 160, 20)], [capsule(0, 0, 160, 32)]), false, 'a capsule that is much higher');
	// Where all is corners before and after, nothing is needed between them. One pixel of room is room, though.
	assert.equal(fits([page(8, 8, 60, 800)], [page(8, 8, 40, 800)]), true);
	assert.equal(fits([page(8, 8, 60, 800)], [page(8, 8, 71, 800)]), false);
});

void test('glass that has only moved is its old edge in one piece on a flat part that shows the wallpaper where it lies now', () => {
	const [before, now] = [[page(18, 106, 860, 640)], [page(140, 106, 860, 640)]];
	const work = job(before, now, { piece: { x: 466, y: 40, width: 1030, height: 800 } });
	refitGlass(work.seen.canvas, work);
	assert.deepEqual([work.seen.canvas.width, work.seen.canvas.height], [1030, 800]);
	const drawn = work.seen.named('drawImage');
	assert.equal(drawn.length, 2);
	const [flat, edge] = drawn;
	assert.ok(flat && edge);
	// The wallpaper of the whole window, hung so that the piece of it behind the canvas shows.
	assert.deepEqual(flat.args, [work.wall, -466, -40, 1536, 832]);
	assert.deepEqual(flat.within, [[140.5, 106.5, 859, 639, 29.5]], 'within the outline of the panel');
	// Larger than it is, around the middle of the panel.
	const zoom = work.seen.named('scale')[0]?.args;
	assert.deepEqual(zoom, [now[0]?.zoom, now[0]?.zoom]);
	// And moved back, or the wallpaper would hang at the middle of the panel by its corner.
	assert.deepEqual(work.seen.named('translate').map((call) => call.args), [[140 + 430, 106 + 320], [-(140 + 430), -(106 + 320)]]);
	// The veil of the page lies on it, as strong as it was.
	const veil = work.seen.named('fillRect').find((call) => call.alpha !== 1);
	assert.deepEqual([veil?.alpha, veil?.fill], [0.12, '#0a143c']);
	// What shows through holes in the wallpaper lies under it, the veil on it, and the reflection of a page on that.
	const layers = work.seen.calls.filter((call) => call.name === 'fillRect' || call.args[0] === work.wall).map((call) => (call.name === 'drawImage' ? 'wallpaper' : call.alpha !== 1 ? 'veil' : typeof call.fill === 'string' ? call.fill : 'reflection'));
	assert.deepEqual(layers, ['#1e1e2e', 'wallpaper', 'veil', 'reflection']);
	// The edge comes after it, the whole panel with the line around it, not stretched.
	assert.equal(edge.args[0], work.old);
	assert.deepEqual(edge.args.slice(1), [16, 104, 864, 644, 138, 104, 864, 644]);
	// The corners of that outline are less round than a circle with the radius of the panel, which would cut the glass off.
	assert.deepEqual(edge.within, [[138, 104, 864, 644, 30 * ROUND_AROUND + 2]], 'held within the outline and the line around it, and nothing else');
	// Its shadow lies behind the canvas, with those of all other panels.
	assert.equal(work.seen.named('fill').length, 0);
});

void test('glass of another width is eight parts of the old picture, or three where it is as high as it was', () => {
	const sameHeight = job([page(18, 106, 860, 640)], [page(140, 106, 738, 640)]);
	refitGlass(sameHeight.seen.canvas, sameHeight);
	const three = sameHeight.seen.named('drawImage').filter((call) => call.args[0] === sameHeight.old);
	assert.deepEqual(three.map((call) => [call.args[3], call.args[7]]), [[37, 37], [790, 668], [37, 37]], 'two corners as they are, and the stretch between them');
	assert.ok(three.every((call) => call.args[4] === 644 && call.args[8] === 644));

	const both = job([page(18, 106, 860, 640)], [page(140, 90, 738, 700)]);
	refitGlass(both.seen.canvas, both);
	const eight = both.seen.named('drawImage').filter((call) => call.args[0] === both.old);
	assert.equal(eight.length, 8);
	// What lies between all four corners is the flat part, which the old picture has nothing of.
	assert.ok(!eight.some((call) => call.args[3] === 790 && call.args[4] === 570));
	assert.ok(eight.every((call) => call.args.slice(1).every((value) => Number.isInteger(value))));
	// Down as across. The left column: each part from where it was to where it is, as long as it was and as it is now.
	assert.deepEqual(eight.slice(0, 3).map((call) => [call.args[2], call.args[4], call.args[6], call.args[8]]), [[104, 37, 88, 37], [141, 570, 125, 630], [711, 37, 755, 37]]);

	// A row of icons is rounder than its edge is wide. Its corner ends where the round end does, not where the bend does.
	const row = { ...capsule(60, 4, 160), bezel: 9 };
	const wider = job([row], [{ ...row, width: 280 }]);
	refitGlass(wider.seen.canvas, wider);
	assert.deepEqual(wider.seen.named('drawImage').filter((call) => call.args[0] === wider.old).map((call) => [call.args[3], call.args[7]]), [[19, 19], [126, 246], [19, 19]]);
});

void test('a capsule that is all edge has no flat part, and one of several takes its own veil', () => {
	const title = capsule(300, 24, 220);
	assert.equal(bezelOf(title), 16, 'the glass of a title bends over all of its height');
	const strip = job([title], [capsule(360, 24, 180)]);
	refitGlass(strip.seen.canvas, strip);
	assert.ok(strip.seen.named('drawImage').every((call) => call.args[0] === strip.old), 'nothing of the wallpaper');
	assert.equal(strip.seen.named('fillRect').length, 0);

	const row = { ...capsule(60, 4, 160), bezel: 9 };
	const sidebar = job([page(8, 44, 284, 760), row], [page(8, 44, 404, 760), { ...row, width: 280 }]);
	refitGlass(sidebar.seen.canvas, sidebar);
	const veils = sidebar.seen.named('fillRect').filter((call) => call.alpha !== 1);
	assert.deepEqual(veils.map((call) => [call.alpha, call.fill]), [[0.12, '#0a143c'], [0.4, '#c8d2fa']]);
	// The reflection lies on the page alone.
	assert.equal(sidebar.seen.named('fillRect').filter((call) => typeof call.fill !== 'string').length, 1);

	// Two capsules in one bar, each over another part of the wallpaper.
	const tabs = [row, { ...row, x: 240 }];
	const deep = { color: { r: 20, g: 30, b: 40 }, strength: 0.7 };
	const bar = job(tabs, tabs.map((tab) => ({ ...tab, width: 150 })), { dress: { ...dress(2), inks: [CAPSULE_VEIL, deep] } as unknown as Dress });
	refitGlass(bar.seen.canvas, bar);
	assert.deepEqual(bar.seen.named('fillRect').filter((call) => call.alpha !== 1).map((call) => [call.alpha, call.fill]), [[0.4, '#c8d2fa'], [0.7, '#141e28']]);
});

void test('glass that floats brings its shadow along under everything, and has no line around it', () => {
	const bar = [{ ...capsule(20, 6, 300, 28), bezel: 8 }];
	const floating = job(bar, [{ ...bar[0], width: 340 } as GlassPanel], { isLoose: true });
	refitGlass(floating.seen.canvas, floating);
	const shadows = floating.seen.named('fill');
	assert.ok(shadows.length > 0 && shadows.every((call) => call.mode === 'destination-over'));
	const edge = floating.seen.named('drawImage').filter((call) => call.args[0] === floating.old);
	assert.ok(edge.every((call) => call.within.length === 1 && call.within[0]?.[0] === 20 && call.within[0][4] === 14), 'held within the panel itself, as round as it was cut out');
	// Without a shadow there is nothing to bring.
	const plain = job(bar, bar, { isLoose: true, dress: { ...dress(1), finish: { ...FINISH, shadow: 0 } } as unknown as Dress });
	refitGlass(plain.seen.canvas, plain);
	assert.equal(plain.seen.named('fill').length, 0);
});

void test('on a screen of another scale the glass is drawn in the pixels of its canvas, and cut from the old picture in the pixels of that', () => {
	// A window that was drawn on a screen with two pixels to one, and is dragged on one with 1.25.
	const work = job([page(18, 106, 860, 640)], [page(140, 90, 738, 700)], { density: 1.25 });
	work.from = { ...work.from, density: 2 };
	refitGlass(work.seen.canvas, work);
	const [flat, ...edge] = work.seen.named('drawImage');
	assert.ok(flat && edge.length === 8);
	assert.deepEqual(flat.within, [[140.5 * 1.25, 90.5 * 1.25, 737 * 1.25, 699 * 1.25, 29.5 * 1.25]]);
	assert.deepEqual(work.seen.named('translate')[0]?.args, [(140 + 369) * 1.25, (90 + 350) * 1.25]);
	// A corner of 37 px is 74 pixels of the old picture and 46 of the canvas.
	assert.deepEqual(edge[0]?.args.slice(1), [32, 208, 74, 74, 173, 110, 46, 46]);
	assert.deepEqual(edge[7]?.args.slice(1), [1760 - 74, 1496 - 74, 74, 74, 1100 - 46, 990 - 46, 46, 46]);
	assert.ok(edge.every((call) => call.within.length === 1));
	assert.deepEqual(edge[0]?.within, [[138 * 1.25, 88 * 1.25, 742 * 1.25, 704 * 1.25, (30 * ROUND_AROUND + 2) * 1.25]]);

	// Glass that floats: its shadow in the pixels of the canvas, too.
	const bar = [{ ...capsule(20, 6, 300, 28), bezel: 8 }];
	const floating = job(bar, [{ ...bar[0], width: 340 } as GlassPanel], { isLoose: true, density: 1.25 });
	refitGlass(floating.seen.canvas, floating);
	assert.deepEqual(floating.seen.named('fill')[0]?.args[0], [21 * 1.25, 7 * 1.25, 338 * 1.25, 26 * 1.25, 13 * 1.25]);
});

void test('the copy of the old picture has nothing where the glass is flat, and the edge fades out towards that', () => {
	const made: ReturnType<typeof recorder>[] = [];
	const world = globalThis as unknown as Record<string, unknown>;
	const before = world.createEl;
	world.createEl = (_tag: string, { attr }: { attr: Record<string, string> }) => {
		const copy = recorder(Number(attr.width), Number(attr.height));
		made.push(copy);
		return copy.canvas;
	};
	try {
		const picture = recorder(900, 800).canvas;
		const title = capsule(300, 24, 220);
		const copy = edgesOf(picture, 1.25, [page(18, 106, 860, 640), title]);
		const [seen] = made;
		assert.ok(seen && copy === seen.canvas);
		assert.deepEqual([copy.width, copy.height], [900, 800]);
		assert.deepEqual(seen.named('drawImage')[0]?.args, [picture, 0, 0]);
		assert.equal(seen.named('drawImage')[0]?.mode, 'source-over', 'the picture is there before anything is taken out of it');
		// One hole, for the page. The capsule is all edge.
		const holes = seen.named('fill');
		assert.equal(holes.length, 1);
		assert.equal(holes[0]?.mode, 'destination-out');
		const [x, y, width, height] = holes[0]?.args[0] as number[];
		const inset = (x ?? 0) / 1.25 - 18;
		assert.ok(inset > 34 * 0.5 && inset < 34, `the hole begins ${inset} px inside an edge of 34`);
		assert.ok(Math.abs((width ?? 0) / 1.25 - (860 - inset * 2)) < 1e-9 && Math.abs((y ?? 0) / 1.25 - 106 - inset) < 1e-9 && (height ?? 0) > 0);
		const soft = /^blur\(([\d.]+)px\)$/.exec(String(seen.named('filter')[0]?.args[0]))?.[1];
		assert.ok(soft, 'its rim is soft');
		// Soft enough that nothing of the hole is left at the outer half of the edge, and nothing of the picture beyond the edge.
		assert.ok(inset - (Number(soft) / 1.25) * 2 >= 34 * 0.4 && inset + (Number(soft) / 1.25) * 2 <= 34 + 0.5);
	} finally {
		world.createEl = before;
	}
});

void test('glass that was only fitted to its place will do while something moves, and is drawn when it rests', () => {
	const drawn = { drawnKey: 'here', drawnDensity: 1.25, isRefitted: false };
	const fitted = { ...drawn, isRefitted: true };
	const rough = { ...drawn, drawnDensity: 0.625 };
	// Elsewhere, or in another look: always.
	for (const pane of [drawn, fitted, rough]) for (const draft of [true, false]) assert.equal(isBehind(pane, 'there', 0.625, draft), true);
	assert.equal(isBehind(drawn, 'here', 1.25, false), false);
	assert.equal(isBehind(rough, 'here', 0.625, true), false, 'a draft is sharp enough for a draft');
	assert.equal(isBehind(rough, 'here', 1.25, false), true);
	assert.equal(isBehind(fitted, 'here', 0.625, true), false);
	assert.equal(isBehind(fitted, 'here', 1.25, true), false, 'however sharp the draft is asked for');
	assert.equal(isBehind(fitted, 'here', 1.25, false), true, 'the finished picture is always worked out');
	assert.equal(isBehind(fitted, 'here', 0.1, false), true);
});

/** A pane with nothing of the app around it. It writes down where its canvas is hung. */
class LonePane extends GlassPane {
	readonly hung: Box[] = [];

	prepare(): void {}

	watched(): Element[] {
		return [];
	}

	/** Where it lies and what glass it has, or null while it cannot be seen. */
	laid: PaneLayout | null = null;

	measure(): PaneLayout | null {
		return this.laid;
	}

	protected override hang(area: Box): void {
		this.hung.push(area);
	}
}

/** What stands on a capsule, as far as a pane touches it: its classes and its variables. */
function standing(): HTMLElement & { classes: Set<string>; set: number } {
	const element = {
		classes: new Set<string>(),
		set: 0,
		classList: {
			add: (...names: string[]) => names.forEach((name) => element.classes.add(name)),
			remove: (...names: string[]) => names.forEach((name) => element.classes.delete(name)),
			toggle: (name: string, on: boolean) => (on ? element.classes.add(name) : element.classes.delete(name)),
		},
		setCssProps: () => void (element.set += 1),
		style: { removeProperty: () => undefined },
	};
	return element as unknown as HTMLElement & { classes: Set<string>; set: number };
}

function lonePane(): { pane: LonePane; copies: ReturnType<typeof recorder>[]; undo: () => void } {
	const copies: ReturnType<typeof recorder>[] = [];
	const world = globalThis as unknown as Record<string, unknown>;
	const before = world.createEl;
	world.createEl = (_tag: string, { attr }: { attr: Record<string, string> }) => {
		const copy = recorder(Number(attr.width), Number(attr.height));
		copies.push(copy);
		return copy.canvas;
	};
	const canvas = Object.assign(recorder(900, 800).canvas, { addEventListener: () => undefined });
	return { pane: new LonePane({} as HTMLElement, canvas), copies, undo: () => void (world.createEl = before) };
}

void test('a pane keeps the picture that was worked out for as long as its canvas shows another, and no longer', () => {
	const { pane, copies, undo } = lonePane();
	try {
		const panels = [page(18, 106, 860, 640)];
		assert.equal(pane.fitsTo('look', panels, 1.25), false, 'nothing has been drawn yet');
		assert.equal(pane.original(), null);
		pane.keep(1.25, panels, 'look');
		assert.equal(pane.isRefitted, false);
		assert.equal(pane.fitsTo('look', [page(140, 106, 738, 640)], 1.25), true);
		assert.equal(pane.fitsTo('another look', panels, 1.25), false);
		assert.equal(pane.fitsTo('look', [], 1.25), false);
		assert.equal(copies.length, 0, 'asking costs nothing');
		const first = pane.original();
		assert.deepEqual([first?.density, first?.panels], [1.25, panels]);
		assert.equal(pane.isRefitted, true, 'from now on the canvas is taken to show something else');
		// The copy, and not the canvas itself, which is cleared before anything is drawn from the picture.
		assert.equal(first?.picture, copies[0]?.canvas);
		assert.deepEqual(copies[0]?.named('drawImage')[0]?.args, [pane.canvas, 0, 0]);
		// The flat part is taken out where it lies in the pixels of the picture.
		const [left, , wide] = copies[0]?.named('fill')[0]?.args[0] as number[];
		assert.ok(Math.abs((wide ?? 0) / 1.25 - (860 - ((left ?? 0) / 1.25 - 18) * 2)) < 1e-9);
		assert.equal(pane.original()?.picture, first?.picture);
		assert.equal(copies.length, 1, 'one copy, however often it is asked for');
		// The next real drawing gives the copy back.
		pane.keep(0.625, panels, 'look');
		assert.deepEqual([copies[0]?.canvas.width, copies[0]?.canvas.height], [0, 0]);
		assert.equal(pane.isRefitted, false);
		assert.equal(pane.original()?.density, 0.625);
		assert.equal(copies.length, 2);
		pane.forget();
		assert.deepEqual([copies[1]?.canvas.width, pane.isRefitted, pane.fitsTo('look', panels, 0.625), pane.original()], [0, false, false, null]);
	} finally {
		undo();
	}
});

void test('a pane that gives its pixels back gives those of the copy back with them', () => {
	const { copies, undo } = lonePane();
	try {
		const canvas = Object.assign(recorder(900, 800).canvas, { addEventListener: () => undefined });
		const pane = new LonePane(standing(), canvas);
		pane.keep(1.25, [page(18, 106, 860, 640)], 'look');
		assert.ok(pane.original());
		pane.remove();
		assert.deepEqual([copies[0]?.canvas.width, copies[0]?.canvas.height, pane.isRefitted, pane.original()], [0, 0, false, null]);
	} finally {
		undo();
	}
});

void test('a pane whose glass was only moved hangs its canvas anew, and gives ink again only when what stands on its capsules has changed', () => {
	const { pane, undo } = lonePane();
	try {
		const [title, button, other] = [standing(), standing(), standing()];
		const ink = { turned: false, ink: { r: 255, g: 255, b: 255 }, color: { r: 0, g: 0, b: 0 }, halo: 0.5 };
		const result = { capsules: [ink, ink], plain: null } as unknown as BakeResult;
		const layout = (x: number, capsules: HTMLElement[][]): PaneLayout => ({ area: { x, y: 0, width: 600, height: 40 }, panels: [], capsules });
		// Without the colours of a page there is nothing here that `wear` could put on a host, so it is given what `move` needs,
		// and the first move puts the ink on, as `wear` would have.
		Object.assign(pane, { last: result, isWorn: true });
		pane.move(layout(100, [[title], [button]]));
		assert.deepEqual([title.classes.size, button.classes.size], [1, 1]);
		pane.move(layout(120, [[title], [button]]));
		assert.deepEqual(pane.hung.map(({ x }) => x), [100, 120]);
		assert.deepEqual([title.set, button.set, other.set], [1, 1, 0], 'the same things stand on the same capsules');
		pane.move(layout(140, [[title], [other]]));
		assert.deepEqual(pane.hung.map(({ x }) => x), [100, 120, 140]);
		assert.ok(other.set > 0 && other.classes.size > 0, 'what is new has its ink');
		assert.deepEqual([button.set, button.classes.size], [1, 0], 'and what has left has lost its own, and is given none');
		pane.move(layout(160, [[title]]));
		assert.equal(pane.hung.length, 4);
		assert.equal(other.classes.size, 0, 'a capsule that has gone leaves no ink behind');
	} finally {
		undo();
	}
});

/** A pane that floats over the others, like the status bar. */
class LoosePane extends LonePane {
	override readonly floats = true;
}

/** One wallpaper behind all panes, as a window has it, with nothing of the app around it. */
class WallPicture extends GlassPicture {
	/** How many panes the shadows between them were painted for, each time. */
	readonly surrounded: number[] = [];
	/** How often a wallpaper was asked for, which is how every real drawing begins. */
	drawings = 0;
	/** What tells the wallpaper behind the panes from any other, or null where there is none. */
	wall: string | null = 'wall';
	/** The wallpaper that a real drawing waits for. */
	coming: Promise<Wallpaper | null> = Promise.resolve(null);
	readonly ground = recorder(1920, 1040).canvas;

	protected override wallBehind(): string | null {
		return this.wall;
	}

	/** How often the wall was asked for as the flat part of the glass shows it. */
	through = 0;

	protected override wallThrough(): HTMLCanvasElement | null {
		this.through += 1;
		return this.ground;
	}

	protected override surround(_look: PaneLook, all: readonly Laid[]): void {
		this.surrounded.push(all.length);
	}

	protected override wallpaper(): Promise<Wallpaper | null> {
		this.drawings += 1;
		return this.coming;
	}
}

void test('while something moves, a pane whose panels only lie elsewhere is fitted to its place, and nothing is worked out', async () => {
	const { copies, undo } = lonePane();
	try {
		// A window of 1536 by 832 on a screen with 1.25 pixels to one.
		const view = { devicePixelRatio: 1.25, ResizeObserver: class {} };
		const frame = { ownerDocument: { defaultView: view }, getBoundingClientRect: () => ({ x: 0, y: 0, width: 1536, height: 832 }) };
		const picture = new WallPicture(frame as unknown as HTMLElement, {} as PictureStore, () => undefined);
		const inner = picture as unknown as { draw(draft: boolean): Promise<void>; styleOf(pane: GlassPane, look: PaneLook): string };
		const look = { glass: GLASS, tone: { dark: true, background: { r: 30, g: 30, b: 46 } } } as unknown as PaneLook;
		// A pane as a real drawing leaves it, with these panels on its canvas.
		const drawn = (Pane: typeof LonePane, panels: GlassPanel[]): { pane: LonePane; seen: ReturnType<typeof recorder> } => {
			const seen = recorder(900, 800);
			const pane = new Pane({} as HTMLElement, Object.assign(seen.canvas, { addEventListener: () => undefined, classList: { toggle: () => undefined } }));
			pane.keep(1.25, panels, inner.styleOf(pane, look) + 'wall');
			Object.assign(pane, { last: { dress: dress(panels.filter((panel) => panel.capsule).length), capsules: [], plain: null }, isWorn: true, drawnKey: 'where it lay', drawnDensity: 1.25 });
			return { pane, seen };
		};
		const note = drawn(LonePane, [page(18, 106, 860, 640)]);
		const strip = { ...capsule(8, 6, 300, 28), bezel: 8 };
		const bar = drawn(LoosePane, [strip]);
		Object.assign(picture, { look, isPaused: false, panes: [note.pane, bar.pane] });
		// The edge of a sidebar was dragged: the note begins 122 px further right and is as much narrower, and the bar is wider.
		note.pane.laid = { area: { x: 466, y: 40, width: 778, height: 792 }, panels: [page(484, 146, 742, 640)], capsules: [] };
		bar.pane.laid = { area: { x: 1200, y: 800, width: 336, height: 32 }, panels: [{ ...strip, x: 1208, y: 806, width: 320 }], capsules: [] };
		await inner.draw(true);
		assert.equal(picture.drawings, 0, 'nothing is worked out');
		assert.deepEqual(picture.surrounded, [2], 'the shadows between the panes go along');
		const [flat, ...edge] = note.seen.named('drawImage');
		assert.ok(flat && edge.length === 3);
		// The area begins at pixel 582.5, so the canvas begins at 583, and the panel lies that much further left on it.
		assert.deepEqual(flat.args, [picture.ground, -583, -50, 1920, 1040]);
		assert.deepEqual(flat.within, [[(484 - 583 / 1.25 + 0.5) * 1.25, 106.5 * 1.25, 741 * 1.25, 639 * 1.25, 29.5 * 1.25]]);
		assert.ok(edge.every((call) => call.args[0] === copies[0]?.canvas));
		assert.deepEqual(note.pane.hung, [{ x: 583 / 1.25, y: 40, width: 972 / 1.25, height: 792 }], 'hung where its pixels are');
		assert.ok(bar.seen.named('fill').length > 0, 'glass that floats brings its shadow');

		// It shows the new place now. The next frame leaves it alone, and when all rests it is worked out.
		const calls = note.seen.calls.length;
		await inner.draw(true);
		assert.deepEqual([note.seen.calls.length, picture.drawings, picture.surrounded.length], [calls, 0, 1]);
		await inner.draw(false);
		assert.equal(picture.drawings, 1);

		// A finished drawing that still waits for its wallpaper was for where things lay before, and gives way.
		let arrive: (wallpaper: Wallpaper) => void = () => undefined;
		picture.coming = new Promise((resolve) => (arrive = resolve));
		const resting = inner.draw(false);
		note.pane.laid = { area: { x: 500, y: 40, width: 744, height: 792 }, panels: [page(518, 146, 708, 640)], capsules: [] };
		await inner.draw(true);
		arrive({ sheet: picture.ground, isStandIn: false });
		await resting;
		assert.deepEqual([picture.drawings, picture.surrounded.length], [2, 2], 'it has painted no shadows and drawn nothing');

		// A note with a wallpaper to itself has none behind its canvas, and is drawn as before.
		picture.coming = Promise.resolve(null);
		picture.wall = null;
		note.pane.laid = { area: { x: 466, y: 40, width: 778, height: 792 }, panels: [page(484, 146, 742, 640)], capsules: [] };
		const fitted = note.seen.calls.length;
		await inner.draw(true);
		assert.deepEqual([note.seen.calls.length, picture.drawings], [fitted, 3]);
	} finally {
		undo();
	}
});

void test('a panel that is fitted to a size at which it is all edge still has something under the hole in its old picture', () => {
	// The upper of two notes is dragged as low as the app lets it be. Its page was 480 px high in the picture and is 48 px
	// now, which is less than two edges of 34.
	const [before, now] = [[page(8, 8, 800, 480)], [page(8, 8, 800, 48)]];
	assert.equal(fits(before, now), true);
	const low = job(before, now, { piece: { x: 0, y: 0, width: 816, height: 64 } });
	refitGlass(low.seen.canvas, low);
	// The copy that the edge is cut from has no middle (`edgesOf`), and both halves of it meet in the middle of the panel.
	const [wall, ...edge] = low.seen.named('drawImage');
	assert.equal(wall?.args[0], low.wall, 'the wallpaper lies under the edge, or the canvas is clear where the old picture had its flat part');
	assert.ok(edge.length > 0 && edge.every((call) => call.args[0] === low.old));
	// Its corners are as round as half its height allows, and the outline that holds the edge goes by that.
	assert.deepEqual(edge[0]?.within, [[6, 6, 804, 52, 24 * ROUND_AROUND + 2]]);
	// The other way round: a panel that was all edge by a pixel and has a flat part now, so thin that it will still do.
	const [thin, thicker] = [[page(8, 8, 800, 66)], [page(8, 8, 800, 69)]];
	assert.equal(fits(thin, thicker), true);
	const higher = job(thin, thicker, { piece: { x: 0, y: 0, width: 816, height: 85 } });
	refitGlass(higher.seen.canvas, higher);
	assert.equal(higher.seen.named('drawImage')[0]?.args[0], higher.wall);
});

void test('whether a picture will do is asked in its own pixels and in those of the canvas', () => {
	const { pane, undo } = lonePane();
	try {
		// One pixel of edge between its corners in a picture as sharp as the screen, and none in a draft of it.
		const [narrow, wide] = [[page(18, 106, 71, 640)], [page(18, 106, 860, 640)]];
		pane.keep(1.25, narrow, 'look');
		assert.equal(pane.fitsTo('look', wide, 1.25), true);
		pane.keep(0.5, narrow, 'look');
		assert.equal(pane.fitsTo('look', wide, 0.5), false);
		// The two are not the same once a window has gone to a screen of a smaller scale. The picture is the one that needs the edge.
		pane.keep(1.25, narrow, 'look');
		assert.equal(pane.fitsTo('look', wide, 0.5), true);
	} finally {
		undo();
	}
});

void test('the finished drawing waits for a hand that rests on the button, but not for long, and not over a rough draft', () => {
	const drawn = { isWorn: true, isRefitted: false, drawnDensity: 1.25 };
	const fitted = { ...drawn, isRefitted: true };
	assert.equal(waitsForHand([drawn, fitted], 1.25, true, 180), true);
	assert.equal(waitsForHand([drawn, fitted], 1.25, false, 180), false, 'the button is up');
	assert.equal(waitsForHand([drawn, fitted], 1.25, true, 1999), true);
	assert.equal(waitsForHand([drawn, fitted], 1.25, true, 2000), false, 'two seconds are long enough');
	assert.equal(waitsForHand([drawn], 1.25, true, 180), false, 'nothing was fitted, so there is nothing to wait with');
	// Nor is glass waited with that is not on the screen: a window that comes back would stay without any until the button came up.
	assert.equal(waitsForHand([{ ...drawn, isWorn: false }, { ...fitted, isWorn: false }], 1.25, true, 180), false);
	assert.equal(waitsForHand([], 1.25, true, 180), false);
	// What is blurred is put right at once, whoever holds what.
	assert.equal(waitsForHand([{ ...drawn, drawnDensity: 0.625 }, fitted], 1.25, true, 180), false, 'a rough draft');
	assert.equal(waitsForHand([drawn, { ...fitted, drawnDensity: 0.625 }], 1.25, true, 180), false, 'glass that was fitted from a rough draft');
	assert.equal(waitsForHand([{ ...drawn, drawnDensity: 0.625, isWorn: false }, fitted], 1.25, true, 180), true, 'unless it is not shown');
});

void test('the sheet of shadows is as it always was beside a note, and says within it what the pictures of its page and its strip say', () => {
	const finish = { shadow: 0.65, depth: 0.75 };
	const [panel, title] = [page(362, 106, 864, 708), capsule(500, 50, 300)];
	const note = { x: 344, y: 40, width: 900, height: 792 };
	const sheet = recorder();
	paintShadows(sheet.canvas, { width: 1536, height: 832 }, [{ panels: [panel], strip: null }, { panels: [title], strip: { within: { ...note, height: 64 }, note } }], finish);
	assert.deepEqual([sheet.canvas.width, sheet.canvas.height], [538, 291]);
	const fills = sheet.named('fill');
	// Two shadows to a panel, a wide one and one close to the glass.
	assert.equal(fills.length, 4 + 2 + 2 + 2);
	// First every shadow whole, in the order of the panels, with nothing to hold the drawing within.
	const plain = recorder();
	paintShadows(plain.canvas, { width: 1536, height: 832 }, [{ panels: [panel, title], strip: null }], finish);
	const shapes = (calls: Call[]): string[] => calls.map((call) => JSON.stringify([call.args[0], call.mode, call.within]));
	assert.deepEqual(shapes(fills.slice(0, 4)), shapes(plain.named('fill').slice(0, 4)), 'as without any strip');
	assert.deepEqual(plain.named('fill').map((call) => [call.mode, call.within.length]), [...Array.from({ length: 4 }, () => ['source-over', 0]), ['destination-out', 0], ['destination-out', 0]]);
	assert.equal(plain.named('clearRect').length + plain.named('fillRect').length, 0);
	// Then the note again. Whole pixels of the sheet that lie in it with one and a half to spare: 344 px are 120.4 of them.
	const within = [122, 16, 433 - 122, 289 - 16];
	const [cleared, ...more] = sheet.named('clearRect');
	assert.ok(cleared && more.length === 0);
	assert.deepEqual(cleared.within, [within], 'nothing beside the note is touched');
	assert.deepEqual(cleared.args, [0, 0, 538, 291], 'and nothing in it is left');
	const at = (call: Call | undefined): number => (call ? sheet.calls.indexOf(call) : -1);
	assert.ok(at(fills[3]) < at(cleared) && at(cleared) < at(fills[4]));
	// Its own capsules within their strip, fading from under the capsule down to where the strip ends, and not at all below that.
	const end = (40 + 64) * 0.35;
	// The strip ends within a row of pixels, and all of that row is its own.
	const strip = [122, 16, 433 - 122, 37 - 16];
	assert.deepEqual(fills.slice(4, 6).map((call) => [(call.args[0] as number[])[2], call.within]), [[(300 - 2) * 0.35, [within, strip]], [(300 - 2) * 0.35, [within, strip]]]);
	const [fade, ...others] = sheet.named('fillRect');
	assert.ok(fade && others.length === 0);
	assert.deepEqual([fade.mode, fade.within, fade.args, typeof fade.fill], ['destination-in', [within, strip], [0, 0, 538, 291], 'object']);
	assert.deepEqual(sheet.named('stop').map((call) => call.args), [[0, '#000'], [1, 'transparent']], 'whole above, and nothing where the strip ends');
	assert.deepEqual(sheet.named('gradient')[0]?.args, [0, (50 + 32) * 0.35, 0, end]);
	assert.ok(at(fills[5]) < at(fade) && at(fade) < at(fills[6]), 'before anything else is there that would fade with them');
	// And all that the other panels throw into the note, whole.
	assert.deepEqual(fills.slice(6, 8).map((call) => [(call.args[0] as number[])[2], call.mode, call.within]), [[(864 - 2) * 0.35, 'source-over', [within]], [(864 - 2) * 0.35, 'source-over', [within]]]);
	// No shadow where a panel lies.
	assert.deepEqual(fills.slice(8).map((call) => [call.mode, call.within.length]), [['destination-out', 0], ['destination-out', 0]]);

	// A note that begins a little further on: 345 px are 120.75 pixels of the sheet, which leaves pixel 122 less than one
	// and a half to spare. Two capsules that end at different heights fade from under the lower one.
	const moved = { ...note, x: 345 };
	const shifted = recorder();
	paintShadows(shifted.canvas, { width: 1536, height: 832 }, [{ panels: [title, capsule(820, 60, 100)], strip: { within: { ...moved, height: 64 }, note: moved } }], finish);
	assert.deepEqual(shifted.named('clearRect')[0]?.within, [[123, 16, 434 - 123, 289 - 16]]);
	assert.deepEqual(shifted.named('gradient')[0]?.args, [0, (60 + 32) * 0.35, 0, end]);
	// A capsule that reaches down to where its strip ends, as a theme may have it: the fade still runs downwards, over the last pixel.
	const tight = recorder();
	paintShadows(tight.canvas, { width: 1536, height: 832 }, [{ panels: [title], strip: { within: { ...note, height: 40 }, note } }], finish);
	assert.deepEqual(tight.named('gradient')[0]?.args, [0, 27, 0, 28]);

	// A strip without capsules, and a note too narrow to have a pixel of the sheet to itself, are left as they are.
	for (const [panels, around] of [[[], note], [[title], { ...note, width: 3 }]] as const) {
		const bare = recorder();
		paintShadows(bare.canvas, { width: 1536, height: 832 }, [{ panels: [panel], strip: null }, { panels, strip: { within: { ...around, height: 64 }, note: around } }], finish);
		assert.equal(bare.named('clearRect').length, 0);
	}
	// Glass without a shadow leaves the sheet empty.
	const none = recorder();
	paintShadows(none.canvas, { width: 1536, height: 832 }, [{ panels: [panel], strip: null }], { shadow: 0, depth: 0.75 });
	assert.deepEqual([none.canvas.width, none.calls.length], [538, 0]);
});

/** The strip above a page, with the capsules for its title and its buttons. */
class StripPane extends LonePane {
	constructor(
		override readonly under: GlassPane,
		canvas: HTMLCanvasElement,
	) {
		super({} as HTMLElement, canvas);
	}
}

/** What a test needs of a picture to drive it by hand. */
interface Driven {
	draw(draft: boolean): Promise<void>;
	layOut(look: PaneLook): Laid[];
	styleOf(pane: GlassPane, look: PaneLook): string;
	keyOf(laid: Laid, look: PaneLook): string;
	drawPane(laid: Laid, look: PaneLook, wallpaper: Wallpaper, wall: string, density: number, draft: boolean): void;
}

void test('the strip above a page is fitted only while the canvas under it is clear, and becomes a picture together with its page', async () => {
	const { undo } = lonePane();
	const world = globalThis as unknown as { window?: unknown };
	const before = world.window;
	const events: string[] = [];
	// Between two panes that only get sharper, the picture gives the window the time to answer. A pane that is out of
	// sight gives its pixels back after seconds, which never pass here.
	world.window = {
		setTimeout: (run: () => void, delay = 0) => {
			if (delay > 0) return 0;
			events.push('pause');
			return setTimeout(run);
		},
		clearTimeout: () => undefined,
	};
	try {
		// A window of 1536 by 832 on a screen with 1.25 pixels to one.
		const view = { devicePixelRatio: 1.25, ResizeObserver: class {} };
		const frame = { ownerDocument: { defaultView: view }, getBoundingClientRect: () => ({ x: 0, y: 0, width: 1536, height: 832 }) };
		const picture = new WallPicture(frame as unknown as HTMLElement, {} as PictureStore, () => undefined);
		const wallpaper = { sheet: picture.ground, isStandIn: false };
		picture.coming = Promise.resolve(wallpaper);
		const inner = picture as unknown as Driven;
		const look = { glass: GLASS, tone: { dark: true, background: { r: 30, g: 30, b: 46 } } } as unknown as PaneLook;
		const names = new Map<GlassPane, string>();
		const made = <Pane extends LonePane>(name: string, make: (canvas: HTMLCanvasElement) => Pane): { pane: Pane; seen: ReturnType<typeof recorder> } => {
			const seen = recorder(900, 800);
			const pane = make(Object.assign(seen.canvas, { addEventListener: () => undefined, classList: { toggle: () => undefined } }));
			const worn = { ...dress(3), needs: { text: { r: 255, g: 255, b: 255 } } };
			Object.assign(pane, { last: { dress: worn, capsules: [], plain: null }, isWorn: true });
			names.set(pane, name);
			return { pane, seen };
		};
		const side = made('sidebar', (canvas) => new LonePane({} as HTMLElement, canvas));
		const note = made('page', (canvas) => new LonePane({} as HTMLElement, canvas));
		const strip = made('strip', (canvas) => new StripPane(note.pane, canvas));
		// A drawing that works nothing out, and leaves a pane as a real one does.
		Object.assign(inner, {
			drawPane: (laid: Laid, _look: PaneLook, _wallpaper: Wallpaper, _wall: string, density: number, draft: boolean) => {
				events.push(`${names.get(laid.pane)} drawn${draft ? ' roughly' : ''}`);
				const { x, y } = laid.layout.area;
				const [left, top] = [Math.round(x * density) / density, Math.round(y * density) / density];
				laid.pane.keep(density, laid.layout.panels.map((panel) => ({ ...panel, x: panel.x - left, y: panel.y - top })), inner.styleOf(laid.pane, look) + 'wall');
				Object.assign(laid.pane, { drawnKey: inner.keyOf(laid, look), drawnDensity: density });
			},
		});
		// The sidebar is `wider` than 300 px, and the note begins that much further right. Between the two the theme leaves
		// so much room that neither has the shadow of the other.
		const lies = (wider: number, title: number, { top = 8, halves = false } = {}): void => {
			const area = { x: 500 + wider, y: 40, width: 900 - wider, height: 792 };
			side.pane.laid = { area: { x: 44, y: 0, width: 300 + wider, height: 832 }, panels: [page(52, top, 284 + wider, 824 - top)], capsules: [] };
			const sheets = halves ? [page(area.x + 18, 106, 400, 708), page(area.x + 430, 106, area.width - 448, 708)] : [page(area.x + 18, 106, area.width - 36, 708)];
			note.pane.laid = { area, panels: sheets, capsules: [] };
			strip.pane.laid = { area: { ...area, height: 64 }, panels: [capsule(area.x + 18, 56, 120), capsule(area.x + 150, 56, title), capsule(area.x + area.width - 124, 56, 106)], capsules: [] };
		};
		const shows = (): boolean[] => [side, note, strip].map(({ pane }) => pane.isRefitted);
		const frameOf = async (panes: readonly LonePane[], draft: boolean): Promise<string[]> => {
			Object.assign(picture, { look, isPaused: false, panes });
			events.length = 0;
			await inner.draw(draft);
			return [...events];
		};
		const usual = [note.pane, strip.pane, side.pane];
		lies(0, 300);
		for (const laid of (Object.assign(picture, { look, isPaused: false, panes: usual }), inner.layOut(look))) inner.drawPane(laid, look, wallpaper, '', 1.25, false);

		// The title gets longer. So little is drawn as it should be at once, as it was before glass could be fitted.
		lies(0, 340);
		assert.deepEqual(await frameOf(usual, true), ['strip drawn']);
		assert.deepEqual([shows(), picture.through], [[false, false, false], 0], 'and the wall is not even asked for');

		// The edge of the sidebar is dragged. Everything is fitted, the page before its strip, in whatever order they come.
		lies(40, 340);
		assert.deepEqual(await frameOf([strip.pane, note.pane, side.pane], true), []);
		assert.deepEqual([shows(), picture.through, picture.surrounded.length], [[true, true, true], 1, 2]);
		assert.ok(strip.seen.named('drawImage').length > 0 && strip.seen.named('fill').length === 0, 'the shadows of its capsules come from behind the canvases');

		// It comes to rest. The page and its strip become pictures in one go, with no pause in which a frame could show
		// the strip without the shadows that the picture of the page covers.
		assert.deepEqual(await frameOf(usual, false), ['pause', 'page drawn', 'strip drawn', 'pause', 'sidebar drawn']);
		assert.deepEqual(shows(), [false, false, false]);

		// A finished drawing works out whatever lies elsewhere by then. Fitted, it would keep the edge of before for good,
		// because nothing comes after a finished drawing.
		lies(45, 340);
		assert.deepEqual(await frameOf(usual, false), ['page drawn', 'strip drawn', 'sidebar drawn']);
		assert.deepEqual(shows(), [false, false, false]);

		// Dragged again, and then the page cannot be fitted any more: it has two panels now. It is drawn roughly, and its
		// strip with it, although that one could have been fitted.
		lies(20, 340);
		assert.deepEqual(await frameOf(usual, true), []);
		lies(30, 340, { halves: true });
		assert.deepEqual(await frameOf(usual, true), ['page drawn roughly', 'strip drawn roughly']);
		assert.deepEqual(shows(), [true, false, false]);
		await frameOf(usual, false);
		assert.deepEqual(shows(), [false, false, false]);

		// The sidebar changes, which is a lot, and the title with it, while the page lies there as a picture. The strip is
		// drawn then. Roughly, and in the colours that it has, like everything that cannot be fitted while much is moving:
		// drawn as a finished picture, it would find its colours anew in the middle of a move.
		lies(30, 380, { top: 48, halves: true });
		assert.deepEqual(await frameOf(usual, true), ['strip drawn roughly']);
		assert.deepEqual(shows(), [true, false, false]);
		await frameOf(usual, false);

		// A strip alone that is so large that it counts as much: the wall is not even asked for, because nothing can be fitted.
		const asked = picture.through;
		const low = strip.pane.laid;
		assert.ok(low);
		strip.pane.laid = { ...low, area: { ...low.area, height: 260 } };
		assert.deepEqual(await frameOf(usual, true), ['strip drawn roughly']);
		assert.equal(picture.through, asked);
		strip.pane.laid = low;
		await frameOf(usual, false);
		assert.deepEqual(shows(), [false, false, false]);

		// The same above a page that is clear from a frame before, and has not changed since: the strip is fitted.
		lies(35, 380, { halves: true });
		assert.deepEqual(await frameOf(usual, true), []);
		assert.deepEqual(shows(), [true, true, true]);
		const fittings = strip.pane.hung.length;
		const painted = picture.surrounded.length;
		lies(35, 420, { top: 48, halves: true });
		assert.deepEqual(await frameOf(usual, true), []);
		assert.deepEqual([shows(), strip.pane.hung.length], [[true, true, true], fittings + 1]);
		assert.deepEqual(picture.surrounded.slice(painted), [3], 'the shadows are painted for every pane, also for the page that lies where it lay');

		// The canvas of the page loses what it showed, as it can at any time, which changes nothing about the strip. The page
		// is drawn, and the strip above it is only fitted, so it is drawn along, in a draft as well.
		const lose = (): void => {
			note.pane.drawnKey = '';
			note.pane.forget();
		};
		lose();
		assert.deepEqual(await frameOf(usual, true), ['page drawn roughly', 'strip drawn roughly']);
		assert.deepEqual(shows(), [true, false, false]);
		// A strip that is a picture has not changed, and is left alone.
		lose();
		assert.deepEqual(await frameOf(usual, true), ['page drawn roughly']);
		await frameOf(usual, false);

		// The strip goes out of sight while it is only fitted, as when another view comes to the front of its tabs, and the
		// page under it becomes a picture meanwhile. It must not come back as it went, with no shadows under its capsules.
		lies(50, 420, { halves: true });
		assert.deepEqual(await frameOf(usual, true), []);
		assert.deepEqual(shows(), [true, true, true]);
		const there = strip.pane.laid;
		strip.pane.laid = null;
		assert.deepEqual(await frameOf(usual, false), ['pause', 'page drawn', 'pause', 'sidebar drawn']);
		strip.pane.laid = there;
		assert.deepEqual(await frameOf(usual, true), ['strip drawn']);
		assert.deepEqual(shows(), [false, false, false]);
		// One that is a picture when it goes out of sight still shows what it should when it comes back, and is left alone.
		strip.pane.laid = null;
		assert.deepEqual(await frameOf(usual, true), []);
		strip.pane.laid = there;
		assert.deepEqual(await frameOf(usual, true), []);

		// Everything is fitted once more, and then the title alone gets longer. So little is drawn as it should be, although
		// its glass could be fitted now.
		lies(55, 420, { halves: true });
		assert.deepEqual(await frameOf(usual, true), []);
		lies(55, 460, { halves: true });
		assert.deepEqual(await frameOf(usual, true), ['strip drawn']);
		assert.deepEqual(shows(), [true, true, false]);
	} finally {
		world.window = before;
		undo();
	}
});

void test('when its time has come, the finished drawing waits once more for a hand that rests on the button, and comes as soon as it lets go', async () => {
	const { undo } = lonePane();
	const world = globalThis as unknown as { window?: unknown; activeDocument?: unknown };
	const before = { window: world.window, activeDocument: world.activeDocument };
	// Timers that run when the test says so, and a button that is held for as long as it says.
	const timers: { run: () => void; delay: number }[] = [];
	let isHeld = true;
	world.window = { setTimeout: (run: () => void, delay = 0) => timers.push({ run, delay }), clearTimeout: () => undefined };
	world.activeDocument = { documentElement: { matches: () => isHeld } };
	try {
		const view = { devicePixelRatio: 1.25, ResizeObserver: class {} };
		const frame = { ownerDocument: { defaultView: view }, getBoundingClientRect: () => ({ x: 0, y: 0, width: 1536, height: 832 }) };
		const picture = new WallPicture(frame as unknown as HTMLElement, {} as PictureStore, () => undefined);
		const inner = picture as unknown as { draw(draft: boolean): Promise<void>; drawIn(delay: number): void; styleOf(pane: GlassPane, look: PaneLook): string };
		const look = { glass: GLASS, tone: { dark: true, background: { r: 30, g: 30, b: 46 } } } as unknown as PaneLook;
		const pane = new LonePane({} as HTMLElement, Object.assign(recorder(900, 800).canvas, { addEventListener: () => undefined, classList: { toggle: () => undefined } }));
		pane.keep(1.25, [page(18, 106, 860, 640)], inner.styleOf(pane, look) + 'wall');
		Object.assign(pane, { last: { dress: dress(0), capsules: [], plain: null }, isWorn: true, drawnKey: 'where it lay', drawnDensity: 1.25 });
		pane.laid = { area: { x: 466, y: 40, width: 778, height: 792 }, panels: [page(484, 146, 742, 640)], capsules: [] };
		Object.assign(picture, { look, isPaused: false, panes: [pane] });
		// A frame of a drag fits the glass to its place, and finds out how sharp the screen is.
		await inner.draw(true);
		assert.deepEqual([pane.isRefitted, picture.drawings], [true, 0]);
		// That is what the wait is counted from.
		const fittedAt = (picture as unknown as { lastFit: number }).lastFit;
		assert.ok(fittedAt > 0 && performance.now() - fittedAt < 5000);
		// The time of the finished drawing comes, so long after glass was last fitted. Whatever else has changed since then,
		// like the seconds of a clock in the status bar, does not count.
		const comes = (still: number): void => {
			inner.drawIn(180);
			// The clock is read when the time has come, not when it was set.
			Object.assign(picture, { lastFit: performance.now() - still, lastChange: performance.now() });
			timers.shift()?.run();
		};
		comes(180);
		assert.deepEqual([timers.map(({ delay }) => delay), picture.drawings], [[180], 0], 'it asks again after the usual time, and draws nothing');
		// Near the end it asks sooner, so that two seconds are two seconds.
		timers.length = 0;
		comes(1900);
		assert.ok(timers.length === 1 && (timers[0]?.delay ?? 0) > 90 && (timers[0]?.delay ?? 0) <= 100, `asked again after ${timers[0]?.delay} ms`);
		assert.equal(picture.drawings, 0);
		isHeld = false;
		timers.shift()?.run();
		assert.deepEqual([timers.length, picture.drawings], [0, 1], 'the hand has let go');
		isHeld = true;
		comes(2000);
		assert.deepEqual([timers.length, picture.drawings], [0, 2], 'held for too long');
		// Glass that was fitted from a rough draft is blurred, and is not left like that. How sharp it should be is what the last frame found.
		Object.assign(pane, { drawnDensity: 0.625 });
		comes(180);
		assert.deepEqual([timers.length, picture.drawings], [0, 3]);
	} finally {
		Object.assign(world, before);
		undo();
	}
});

void test('a real drawing writes down what the next fitting needs, and the capsules above a page fade in it as they do on the sheet of shadows', async () => {
	const world = globalThis as unknown as Record<string, unknown>;
	const before = { createEl: world.createEl, Path2D: world.Path2D };
	// A canvas that also hands out pixels, all of them black, and takes them back. The drawing needs no more of one to get through.
	const made: ReturnType<typeof recorder>[] = [];
	const withPixels = (seen: ReturnType<typeof recorder>): HTMLCanvasElement => {
		const data = (_x: number, _y: number, width: number, height: number): Pick<ImageData, 'width' | 'height' | 'data'> => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
		Object.assign(seen.canvas.getContext('2d') ?? {}, { getImageData: data, putImageData: () => undefined });
		made.push(seen);
		return Object.assign(seen.canvas, { addEventListener: () => undefined, classList: { toggle: () => undefined, contains: () => false } });
	};
	world.createEl = (_tag: string, { attr }: { attr: Record<string, string> }) => withPixels(recorder(Number(attr.width), Number(attr.height)));
	world.Path2D = class {
		rect(): void {}

		roundRect(): void {}
	};
	try {
		// A window of 320 by 200 on a screen with 1.25 pixels to one.
		const view = { devicePixelRatio: 1.25, ResizeObserver: class {} };
		const frame = { ownerDocument: { defaultView: view }, getBoundingClientRect: () => ({ x: 0, y: 0, width: 320, height: 200 }) };
		const picture = new WallPicture(frame as unknown as HTMLElement, {} as PictureStore, () => undefined);
		picture.coming = Promise.resolve({ sheet: withPixels(recorder(400, 250)), isStandIn: false });
		const inner = picture as unknown as Driven;
		const tone = { dark: true, text: { r: 220, g: 220, b: 230 }, background: { r: 30, g: 30, b: 46 }, ratio: 4.5, marks: 3, spared: 0.1 };
		const look = { glass: GLASS, tone, picture: { kind: 'scene', name: 'ribbons' }, fallback: { kind: 'scene', name: 'ribbons' } } as unknown as PaneLook;
		const note = new LonePane(standing(), withPixels(recorder()));
		const strip = Object.assign(new StripPane(note, withPixels(recorder())), { host: standing() });
		const area = { x: 100.4, y: 20, width: 200, height: 160 };
		const sheet = { ...page(110.4, 64, 180, 110), radius: 20 };
		note.laid = { area, panels: [sheet], capsules: [] };
		strip.laid = { area: { ...area, height: 40 }, panels: [capsule(120.4, 24, 80, 28)], capsules: [] };
		Object.assign(picture, { look, isPaused: false, panes: [note, strip] });
		made.length = 0;
		await inner.draw(false);
		assert.deepEqual([picture.drawings, note.drawnDensity, note.canvas.width, strip.canvas.height], [1, 1.25, 250, 50]);
		// The area begins at pixel 125.5, so the canvas begins at 126, and the panel lies that much further left on it.
		const from = note.original();
		assert.deepEqual([from?.density, from?.panels], [1.25, [{ ...sheet, x: 110.4 - 126 / 1.25, y: 64 - 25 / 1.25 }]]);
		// It will do for the same glass elsewhere, as long as the same wall lies behind it.
		assert.equal(note.fitsTo(inner.styleOf(note, look) + 'wall', [{ ...sheet, x: 40, width: 150 }], 1.25), true);
		assert.equal(note.fitsTo(inner.styleOf(note, look) + 'another wall', [{ ...sheet, x: 40, width: 150 }], 1.25), false);
		// The shadow of the capsule fades from under it, 4 + 28 px down the strip, to where the canvas of the strip ends.
		const fades = made.flatMap((one) => one.named('gradient').map((call) => call.args)).filter(([across]) => across === 0);
		assert.deepEqual(fades, [[0, 32 * 1.25, 0, 50]]);
	} finally {
		Object.assign(world, before);
	}
});

void test('the window paints the sheet of shadows with the strips of its notes, and again only when something about it has changed', () => {
	const world = globalThis as unknown as { MutationObserver?: unknown };
	const before = world.MutationObserver;
	world.MutationObserver = class {};
	try {
		// The ground of a window has two canvases: the wall, and the sheet of shadows on it.
		const made: ReturnType<typeof recorder>[] = [];
		const ground = {
			createEl: () => {
				const one = recorder();
				made.push(one);
				return one.canvas;
			},
		};
		const frame = { ownerDocument: { defaultView: { ResizeObserver: class {} } }, createDiv: () => ground, clientWidth: 1536, clientHeight: 832 };
		const picture = new WindowPicture(frame as unknown as HTMLElement, {} as HTMLElement, {} as PictureStore, () => undefined, () => undefined, () => undefined);
		const inner = picture as unknown as { surround(look: PaneLook, all: readonly Pick<Laid, 'pane' | 'layout'>[]): void };
		const sheet = made[1];
		assert.ok(sheet);
		const note = { x: 344, y: 40, width: 900, height: 792 };
		const below = { floats: false, under: null } as GlassPane;
		const above = { floats: false, under: below } as GlassPane;
		const lies = (title: number): Pick<Laid, 'pane' | 'layout'>[] => [
			{ pane: below, layout: { area: note, panels: [page(362, 106, 864, 708)], capsules: [] } },
			{ pane: above, layout: { area: { ...note, height: 64 }, panels: [capsule(500, 50, title)], capsules: [] } },
		];
		const look = { glass: GLASS } as unknown as PaneLook;
		inner.surround(look, lies(300));
		assert.deepEqual([sheet.canvas.width, sheet.named('clearRect').length], [538, 1], 'the note of the strip is painted a second time');
		const calls = sheet.calls.length;
		inner.surround(look, lies(300));
		assert.equal(sheet.calls.length, calls, 'nothing has changed, so nothing is painted');
		inner.surround(look, lies(340));
		assert.equal(sheet.named('clearRect').length, 2, 'a capsule is wider');
	} finally {
		world.MutationObserver = before;
	}
});
