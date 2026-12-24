import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alone, beyondEdges, canMove, carryFocus, colorsBeside, commonColor, dragFocus, fadeLength, firstFocus, inWholePixels, kinship, openSides, placePicture, restlessness, smoothAlong, sway, switchFocus, towards, type Box, type Framing, type Sample, type Side, type Size } from '../src/pages/framing';
import { pictureSource } from '../src/pages/picture-store';
import { defaultPageGlass, type PageGlass } from '../src/settings/model';
import { hexToRgb, mix, rgbToHex, type Rgb } from '../src/style/color';

const PORTRAIT: Size = { width: 736, height: 1003 };
const PANORAMA: Size = { width: 3000, height: 1000 };
const PAGES: Size[] = [
	{ width: 1200, height: 800 },
	{ width: 500, height: 900 },
	{ width: 736, height: 1003 },
];

const placed = (picture: Size, page: Size, framing: Partial<Framing> = {}): Box => placePicture(picture, page, { fit: 'cover', zoom: 100, focusX: 50, focusY: 50, ...framing });
const near = (one: number, other: number, within = 1e-6): boolean => Math.abs(one - other) < within;

void test('a picture that covers the page leaves nothing open, whatever its shape, size and place', () => {
	for (const picture of [PORTRAIT, PANORAMA]) {
		for (const page of PAGES) {
			for (const zoom of [100, 135, 400]) {
				for (const focus of [0, 37, 50, 100]) {
					const box = placed(picture, page, { zoom, focusX: focus, focusY: 100 - focus });
					assert.deepEqual(openSides(box, page), []);
					assert.ok(near(box.width / box.height, picture.width / picture.height), 'keeps its shape');
				}
			}
			// No larger than it has to be.
			const { width, height } = placed(picture, page);
			assert.ok(near(width, page.width) || near(height, page.height));
		}
	}
});

void test('a picture that shows whole leaves room on one axis only, at the sides that the focus leaves open', () => {
	const page = { width: 1200, height: 800 };
	const whole = placed(PORTRAIT, page, { fit: 'contain' });
	assert.ok(near(whole.height, 800) && whole.width < 1200);
	const open = (picture: Size, framing: Partial<Framing>): string[] => openSides(placed(picture, page, { fit: 'contain', ...framing }), page);
	assert.deepEqual(open(PORTRAIT, {}), ['left', 'right']);
	assert.deepEqual(open(PORTRAIT, { focusX: 0 }), ['right']);
	assert.deepEqual(open(PORTRAIT, { focusX: 100, focusY: 0 }), ['left']);
	assert.deepEqual(open(PANORAMA, {}), ['top', 'bottom']);
	assert.deepEqual(open(PANORAMA, { focusY: 100 }), ['top']);
	// Large enough, it covers the page after all.
	assert.deepEqual(open(PORTRAIT, { zoom: 150 }), ['left', 'right']);
	assert.deepEqual(open(PORTRAIT, { zoom: 210 }), []);
	// A picture of the same shape has nothing beside it.
	assert.deepEqual(open({ width: 2400, height: 1600 }, {}), []);
	// Half a pixel on either side is where the first and the last column of the page would stay empty.
	assert.deepEqual(openSides(placed({ width: 1200, height: 800 }, { width: 1201, height: 800 }, { fit: 'contain' }), { width: 1201, height: 800 }), ['left', 'right']);
});

void test('the focus chooses the part that shows, from one edge to the other', () => {
	const page = { width: 1200, height: 800 };
	const [top, middle, bottom] = [0, 50, 100].map((focusY) => placed(PORTRAIT, page, { focusY }));
	assert.ok(top && middle && bottom);
	assert.ok(near(top.y, 0));
	assert.ok(near(bottom.y + bottom.height, 800));
	assert.ok(near(middle.y, (800 - middle.height) / 2));
});

void test('what is dragged stays under the pointer', () => {
	const page = { width: 1200, height: 800 };
	for (const framing of [{ fit: 'cover', zoom: 160 }, { fit: 'contain', zoom: 100 }, { fit: 'contain', zoom: 130 }, { fit: 'contain', zoom: 400 }] as const) {
		const start = { focusX: 40, focusY: 30 };
		const before = placed(PORTRAIT, page, { ...framing, ...start });
		const [byX, byY] = [36, -24];
		const after = placed(PORTRAIT, page, { ...framing, ...dragFocus(before, page, framing.fit, start, byX, byY) });
		// The page over a picture that covers it, which is the picture moving the other way, and otherwise the picture itself, whatever its size.
		const along = (axis: 'x' | 'y', length: 'width' | 'height', by: number): void => {
			const room = Math.abs(page[length] - before[length]);
			const moved = after[axis] - before[axis];
			const wanted = room < 0.5 ? 0 : framing.fit === 'cover' ? -by : by;
			assert.ok(Math.abs(moved - wanted) < room / 1000 + 1e-6, `${framing.fit} ${framing.zoom} ${axis}: ${moved} for ${wanted}`);
		};
		along('x', 'width', byX);
		along('y', 'height', byY);
	}
	// It stops at the edges, and stays where there is no room to move.
	const box = placed(PORTRAIT, page);
	assert.deepEqual(dragFocus(box, page, 'cover', { focusX: 50, focusY: 50 }, 500, 5000), { focusX: 50, focusY: 100 });
	assert.deepEqual(dragFocus(box, page, 'cover', { focusX: 50, focusY: 50 }, 0, -5000), { focusX: 50, focusY: 0 });
	const whole = placed(PORTRAIT, page, { fit: 'contain' });
	assert.deepEqual(dragFocus(whole, page, 'contain', { focusX: 50, focusY: 50 }, 5000, 500), { focusX: 100, focusY: 50 });
});

void test('a picture starts where a face shows, and where a whole one leaves the calm part to the text', () => {
	const [wide, narrow] = [alone({ width: 1236, height: 760 }), alone({ width: 500, height: 900 })];
	assert.deepEqual(firstFocus(PORTRAIT, wide, 'cover'), { focusX: 50, focusY: 25 });
	assert.deepEqual(firstFocus(PORTRAIT, wide, 'contain'), { focusX: 100, focusY: 50 });
	// Here it is the sides that are cut off.
	assert.deepEqual(firstFocus(PORTRAIT, narrow, 'cover'), { focusX: 50, focusY: 50 });
	assert.deepEqual(firstFocus(PORTRAIT, narrow, 'contain'), { focusX: 50, focusY: 100 });
	assert.deepEqual(firstFocus(PANORAMA, wide, 'cover'), { focusX: 50, focusY: 50 });
	// Of a landscape something is cut off above and below, and what matters is in the middle.
	assert.deepEqual(firstFocus({ width: 1600, height: 1200 }, wide, 'cover'), { focusX: 50, focusY: 50 });
	assert.deepEqual(firstFocus(PANORAMA, wide, 'contain'), { focusX: 50, focusY: 100 });
	for (const fit of ['cover', 'contain'] as const) assert.deepEqual(firstFocus({ width: 2472, height: 1520 }, wide, fit), { focusX: 50, focusY: 50 });
});

void test('in a window that the wallpaper fills, a whole picture starts beside the text and not under a sidebar', () => {
	const place = { frame: { width: 1920, height: 1040 }, note: { x: 430, y: 50, width: 1115, height: 990 } };
	const at = (picture: Size, framing: Partial<Framing>): Box => placed(picture, place.frame, { fit: 'contain', ...framing });
	const start = at(PORTRAIT, firstFocus(PORTRAIT, place, 'contain'));
	assert.ok(near(start.x + start.width, 1545, 1.5), String(start.x + start.width));
	// One that is wider than the note reaches as far to the right as it can without that.
	const wide = { width: 1500, height: 1000 };
	assert.deepEqual(firstFocus(wide, place, 'contain'), { focusX: 0, focusY: 50 });
	// Of one that covers everything it is the same part as on a page.
	assert.deepEqual(firstFocus(PORTRAIT, place, 'cover'), { focusX: 50, focusY: 25 });
	assert.deepEqual(firstFocus(PANORAMA, place, 'contain'), { focusX: 50, focusY: 100 });
});

void test('a whole picture stays where it is on the note when the wallpaper begins to fill the window, and ceases to', () => {
	const page = alone({ width: 1115, height: 990 });
	const inWindow = { frame: { width: 1920, height: 1040 }, note: { x: 430, y: 50, width: 1115, height: 990 } };
	const rest = { fit: 'contain', zoom: 100 } as const;
	for (const picture of [PORTRAIT, PANORAMA, { width: 1500, height: 1000 }]) {
		const start = firstFocus(picture, page, 'contain');
		const there = carryFocus(picture, { ...rest, ...start }, page, inWindow);
		assert.deepEqual(there, firstFocus(picture, inWindow, 'contain'));
		assert.deepEqual(carryFocus(picture, { ...rest, ...there }, inWindow, page), start);
	}
	// Also after someone has moved it, there and back.
	const moved = { focusX: 30, focusY: 50 };
	const there = carryFocus(PORTRAIT, { ...rest, ...moved }, page, inWindow);
	const box = placed(PORTRAIT, inWindow.frame, { ...rest, ...there });
	assert.ok(near((box.x - 430) / (1115 - box.width), 0.3, 0.003));
	assert.ok(near(carryFocus(PORTRAIT, { ...rest, ...there }, inWindow, page).focusX, 30, 0.3));
	// From under a sidebar it comes back to the edge of the note.
	assert.equal(carryFocus(PORTRAIT, { ...rest, focusX: 100, focusY: 50 }, inWindow, page).focusX, 100);
	assert.equal(carryFocus(PORTRAIT, { ...rest, focusX: 0, focusY: 50 }, inWindow, page).focusX, 0);
	assert.deepEqual(carryFocus(PORTRAIT, { fit: 'cover', zoom: 100, focusX: 40, focusY: 25 }, page, inWindow), { focusX: 40, focusY: 25 });
});

void test('another way of showing keeps what the user has moved, and remembers where the picture lay', () => {
	const [covering, whole] = [{ focusX: 50, focusY: 25 }, { focusX: 100, focusY: 50 }];
	assert.deepEqual(switchFocus(covering, covering, whole, null), whole);
	assert.deepEqual(switchFocus({ focusX: 50, focusY: 40 }, covering, whole, null), { focusX: 100, focusY: 40 });
	// The middle is where the other way starts, but here someone has put it there.
	assert.deepEqual(switchFocus({ focusX: 50, focusY: 25 }, covering, whole, { focusX: 50, focusY: 50 }), { focusX: 50, focusY: 50 });
});

void test('a picture of nearly the shape of the page has no room to move, and a drag does not leave it at one of its ends', () => {
	const page = { width: 1236, height: 760 };
	const moves = (picture: Size, framing: Partial<Framing> = {}): boolean => canMove(picture, page, { fit: 'cover', zoom: 100, focusX: 50, focusY: 50, ...framing });
	assert.equal(moves({ width: 2560, height: 1600 }), false);
	assert.equal(moves({ width: 2560, height: 1600 }, { zoom: 105 }), true);
	assert.equal(moves(PORTRAIT), true);
	assert.equal(moves(PORTRAIT, { fit: 'contain' }), true);
	for (const fit of ['cover', 'contain'] as const) {
		const still = placed({ width: 2560, height: 1600 }, page, { fit });
		assert.deepEqual(dragFocus(still, page, fit, { focusX: 50, focusY: 50 }, 60, 60), { focusX: 50, focusY: 50 });
	}
});

const colors = (...groups: [string | null, number][]): (Rgb | null)[] => groups.flatMap(([color, count]) => Array.from({ length: count }, () => (color === null ? null : hexToRgb(color))));
const seen = (...groups: [string, number][]): Sample[] => groups.flatMap(([color, count]) => Array.from({ length: count }, () => ({ color: hexToRgb(color), weight: 1 })));

void test('the colour of an edge is one that most of it is close to, and never one that is not there', () => {
	const found = (...groups: [string, number][]): string => rgbToHex(commonColor(seen(...groups)) ?? { r: 0, g: 0, b: 0 });
	assert.equal(found(['#ffffff', 50], ['#1e3050', 26], ['#b02838', 20]), '#ffffff');
	// The middle values of the channels would make a violet of these, which nothing in the picture has.
	assert.equal(found(['#d02030', 40], ['#2030c0', 30], ['#e8e0f0', 26]), '#d02030');
	// Of colours that go over into each other it is one in the middle of them.
	const far = (one: Rgb | null, hex: string): number => {
		const other = hexToRgb(hex);
		return one ? Math.hypot(one.r - other.r, one.g - other.g, one.b - other.b) : Infinity;
	};
	assert.ok(far(commonColor(seen(['#7eb0e8', 30], ['#86b6ea', 40], ['#8ebcec', 30], ['#ffffff', 20])), '#86b6ea') < 4);
	const between = commonColor(seen(['#7cace4', 50], ['#8cbcf4', 45]));
	assert.ok(far(between, '#7cace4') > 5 && far(between, '#8cbcf4') > 5, rgbToHex(between ?? { r: 0, g: 0, b: 0 }));
	// Sixty shades of blue are more of a sky than thirty points that have exactly the same red.
	const shades = Array.from({ length: 60 }, (_, index): Sample => ({ color: { r: 100 + index, g: 150 + index / 2, b: 225 }, weight: 1 }));
	assert.ok(far(commonColor([...seen(['#c03020', 30]), ...shades]), '#82a5e1') < 12);
	assert.equal(commonColor([]), null);
});

/** The four colours as text, or null. A side that is not given is all white. */
function beside(edges: Partial<Record<Side, (Rgb | null)[]>>): Record<Side, string> | null {
	const white = colors(['#ffffff', 96]);
	const found = colorsBeside({ left: white, right: white, top: white, bottom: white, ...edges });
	return found && { left: rgbToHex(found.left), right: rgbToHex(found.right), top: rgbToHex(found.top), bottom: rgbToHex(found.bottom) };
}

void test('left and right of a picture get the same colour, above and below each its own', () => {
	// A portrait on white, with hair and an arm along most of its right edge.
	const portrait = beside({ right: colors(['#b06070', 50], ['#ffffff', 20], ['#4a5a80', 26]) });
	assert.deepEqual([portrait?.left, portrait?.right], ['#ffffff', '#ffffff']);
	// Of a landscape it is the sky, unless there is hardly any of it. Above it and below it there is room for both.
	const landscape = (sky: number): Record<Side, string> | null => {
		const edge = colors(['#7fa8e1', sky], ['#2f6e3a', 96 - sky]);
		return beside({ left: edge, right: edge, top: colors(['#7fa8e1', 96]), bottom: colors(['#2f6e3a', 96]) });
	};
	assert.deepEqual(landscape(42), { left: '#7fa8e1', right: '#7fa8e1', top: '#7fa8e1', bottom: '#2f6e3a' });
	assert.deepEqual(landscape(32), { left: '#2f6e3a', right: '#2f6e3a', top: '#7fa8e1', bottom: '#2f6e3a' });
});

void test('hair that reaches the upper edge of a portrait is not its background, but a sky between two trees is', () => {
	// Dark red strands with white and pale pink between them. White shows in one corner, and in the other lies a shadow.
	const hair = colors(['#ffffff', 12], ['#a14f63', 24], ['#f2c9d0', 13], ['#9c4a5e', 23], ['#f2c9d0', 12], ['#ffffff', 12]);
	const [sky, shadow] = [['#7fa8e1', 72], ['#204060', 24]] as [[string, number], [string, number]];
	assert.equal(beside({ top: hair, left: colors(shadow, sky), right: colors(['#ffffff', 24], sky) })?.top, '#ffffff');
	assert.equal(beside({ bottom: hair, left: colors(sky, shadow), right: colors(sky, ['#ffffff', 24]) })?.bottom, '#ffffff');
	// Where one colour has most of the edge it stays, whatever lies in the corners.
	const tree = colors(['#264f25', 96]);
	assert.equal(beside({ left: tree, right: tree, top: colors(['#264f25', 21], ['#5aa2e6', 54], ['#264f25', 21]) })?.top, '#5aa2e6');
});

void test('round corners are no reason to leave the room beside a picture empty, but a figure that was cut out has no background', () => {
	const round = colors([null, 9], ['#204060', 78], [null, 9]);
	assert.deepEqual(beside({ left: round, right: round, top: round, bottom: round }), { left: '#204060', right: '#204060', top: '#204060', bottom: '#204060' });
	const [none, coat] = [colors([null, 96]), colors(['#5a6ea8', 96])];
	// It stands on the lower edge and touches others, and what it has there is no background either.
	assert.equal(beside({ left: none, right: none, top: none, bottom: coat }), null);
	assert.equal(beside({ left: colors([null, 60], ['#5a6ea8', 36]), right: coat, top: coat, bottom: coat }), null);
	assert.equal(beside({ top: colors([null, 45], ['#5a6ea8', 51]) }), null);
	// Several people side by side fill the lower edge and most of the others, but above their heads there is nothing.
	const shoulders = colors([null, 24], ['#5a6ea8', 72]);
	assert.equal(beside({ left: shoulders, right: shoulders, top: none, bottom: coat }), null);
});

void test('a clear margin on one side, or a picture that fades out, does not make it a figure', () => {
	const [none, picture] = [colors([null, 96]), colors(['#204060', 96])];
	for (const side of ['left', 'right', 'top', 'bottom'] as const) {
		const found = beside({ left: picture, right: picture, top: picture, bottom: picture, [side]: none });
		assert.deepEqual(found, { left: '#204060', right: '#204060', top: '#204060', bottom: '#204060' }, side);
	}
	const two = beside({ left: picture, right: none, top: picture, bottom: none });
	assert.equal(two, null);
});

/** An edge of 96 points without holes. */
const edgeOf = (...groups: [string, number][]): Rgb[] => groups.flatMap(([color, count]) => Array.from({ length: count }, () => hexToRgb(color)));
/** From one colour to another, in even steps. */
const ramp = (from: string, to: string, count: number): Rgb[] => Array.from({ length: count }, (_, step) => mix(hexToRgb(to), hexToRgb(from), step / (count - 1)));
const apart = (one: Rgb, other: Rgb): number => Math.hypot(one.r - other.r, one.g - other.g, one.b - other.b);
const far = (one: readonly Rgb[], other: readonly Rgb[]): number => Math.max(...one.map((color, index) => apart(color, other[index] ?? { r: 999, g: 999, b: 999 })));
/** What goes on beside a picture whose solid colours are those of the plugin. */
function goingOn(edges: Record<Side, Rgb[]>): { colors: Record<Side, Rgb>; beyond: Record<Side, Rgb[]> } {
	const solid = colorsBeside(edges);
	assert.ok(solid);
	return { colors: solid, beyond: beyondEdges(edges, solid) };
}

void test('colours along an edge are blurred without a change of what they are on the whole', () => {
	const steps = edgeOf(['#102040', 48], ['#e0c0a0', 48]);
	const soft = smoothAlong(steps, 0.05);
	assert.equal(soft.length, 96);
	assert.ok(apart(soft[0] ?? steps[95]!, hexToRgb('#102040')) < 0.5 && apart(soft[95] ?? steps[0]!, hexToRgb('#e0c0a0')) < 0.5);
	soft.slice(1).forEach((color, index) => assert.ok(color.r >= (soft[index]?.r ?? 0) - 1e-9, 'one way only'));
	const mean = (colors: readonly Rgb[]): number => colors.reduce((sum, { r }) => sum + r, 0) / colors.length;
	assert.ok(Math.abs(mean(soft) - mean(steps)) < 0.01);
	assert.deepEqual(smoothAlong(steps, 0).map(rgbToHex), steps.map(rgbToHex));
});

void test('a horizon is a quiet edge, and hair, a gap and a hand along it are not', () => {
	const horizon = edgeOf(['#7fa8e1', 50], ['#2f6e3a', 46]);
	const figure = edgeOf(['#3a4a90', 22], ['#ffffff', 20], ['#c08090', 26], ['#4a6ab0', 28]);
	assert.ok(restlessness(horizon, true) < 1, String(restlessness(horizon, true)));
	assert.ok(restlessness(figure, true) > 80, String(restlessness(figure, true)));
	assert.equal(restlessness(edgeOf(['#ffffff', 96]), true), 0);
	// Above and below, such a step is no horizon.
	assert.ok(restlessness(horizon, false) > 80, String(restlessness(horizon, false)));
	assert.equal(restlessness(edgeOf(['#ffffff', 96]), false), 0);
	// A sky that gets paler towards the horizon is no less quiet, and neither is one that goes from the evening to the night above the picture.
	const pale = [...ramp('#5f86c4', '#d8e4ee', 56), ...edgeOf(['#2f4a2c', 40])];
	assert.ok(restlessness(pale, true) < 1, String(restlessness(pale, true)));
	assert.equal(restlessness(ramp('#e8955a', '#1c2650', 96), false), 0);
	// Leaves and grass are fine detail, which nobody sees in what is drawn out from them.
	const leaves = Array.from({ length: 96 }, (_, index) => hexToRgb(index % 2 ? '#1f3f1c' : '#3c7431'));
	for (const side of [true, false]) assert.ok(restlessness(leaves, side) < 1, String(restlessness(leaves, side)));
});

void test('beside a figure it is the background that goes on, and beside a landscape its own edge', () => {
	const white = edgeOf(['#ffffff', 96]);
	// The user's own picture: white and pale blue on the left, and on the right hair, a gap, a hand and a sleeve.
	const [calm, figure] = [edgeOf(['#ffffff', 60], ['#c8d0ea', 36]), edgeOf(['#3a4a90', 22], ['#ffffff', 20], ['#c08090', 26], ['#4a6ab0', 28])];
	const portrait = goingOn({ left: calm, right: figure, top: white, bottom: edgeOf(['#c8d0ea', 96]) });
	assert.ok(far(portrait.beyond.left, calm) < 1e-6, 'its quiet side as it is');
	assert.ok(far(portrait.beyond.right, calm) < 40, `what lies behind the figure, and not ${far(portrait.beyond.right, calm)} from it`);
	assert.ok(portrait.beyond.right.every((color, index) => apart(color, figure[index] ?? color) < 1 || apart(color, calm[index] ?? color) < apart(color, figure[index] ?? color)));
	// The horizon of a landscape goes on at both sides, also with a cloud on one of them.
	const [left, right] = [edgeOf(['#7fa8e1', 50], ['#2f6e3a', 46]), edgeOf(['#7fa8e1', 14], ['#ffffff', 12], ['#7fa8e1', 24], ['#2f6e3a', 46])];
	const landscape = goingOn({ left, right, top: edgeOf(['#7fa8e1', 96]), bottom: edgeOf(['#2f6e3a', 96]) });
	assert.ok(far(landscape.beyond.left, left) < 1e-6);
	for (const at of [5, 40, 60, 90]) assert.ok(apart(landscape.beyond.right[at] ?? left[0]!, left[at] ?? left[0]!) < 1, String(at));
	// A picture of two halves has two backgrounds, and each goes on at its own side.
	const halves = goingOn({ left: edgeOf(['#2060c0', 96]), right: edgeOf(['#e08030', 96]), top: edgeOf(['#2060c0', 48], ['#e08030', 48]), bottom: edgeOf(['#2060c0', 48], ['#e08030', 48]) });
	assert.ok(far(halves.beyond.left, edgeOf(['#2060c0', 96])) < 1e-6 && far(halves.beyond.right, edgeOf(['#e08030', 96])) < 1e-6);
	// Light and shade on a wall are no reason to take its colour from the other side.
	const wall = edgeOf(['#2060c0', 30], ['#3a78d4', 30], ['#2060c0', 36]);
	assert.ok(far(goingOn({ left: wall, right: edgeOf(['#e08030', 96]), top: wall, bottom: wall }).beyond.left, wall) < 1e-6);
	// Above a portrait it is not the strands of hair at its upper edge, and not what lies beside the picture either.
	const hair = edgeOf(['#ffffff', 12], ['#a14f63', 24], ['#f2c9d0', 13], ['#9c4a5e', 23], ['#ffffff', 24]);
	const sides = edgeOf(['#ffffff', 30], ['#7fa8e1', 66]);
	const crown = goingOn({ left: sides, right: sides, top: hair, bottom: white });
	assert.ok(far(crown.beyond.top, white) < 60, String(far(crown.beyond.top, white)));
	// Nor is it when they lie there from pale to dark, one after the other.
	const close = goingOn({ left: white, right: white, top: edgeOf(['#ffffff', 20], ['#f2c9d0', 30], ['#a14f63', 30], ['#3a3050', 16]), bottom: white });
	assert.ok(far(close.beyond.top, white) < 60, String(far(close.beyond.top, white)));
});

void test('a wall or a person at one side does not colour the sky at the other', () => {
	// The sky gets paler towards the horizon, a cloud lies in it, and there are trees on the ground.
	const land = [...ramp('#4a78b8', '#c8dcee', 22), ...edgeOf(['#ffffff', 8]), ...ramp('#a8c8e4', '#e8eef2', 24), ...edgeOf(['#2f4a2c', 10], ['#7da05e', 12], ['#2a4226', 20])];
	const above = edgeOf(['#4a78b8', 96]);
	for (const thing of ['#6a4a34', '#141018', '#c03028']) {
		const { beyond, colors } = goingOn({ left: land, right: edgeOf([thing, 96]), top: above, bottom: edgeOf(['#2a4226', 96]) });
		assert.equal(rgbToHex(colors.left), thing, 'more of both edges has this colour than any other');
		assert.ok(restlessness(land, true) > 20 && far(beyond.left, land) < 1e-6, thing);
	}
	// It is borrowed where the picture has the same colour above, or where some of it shows at that edge.
	const white = edgeOf(['#ffffff', 96]);
	const covered = edgeOf(['#3a4a90', 22], ['#a14f63', 14], ['#f2c9d0', 14], ['#9c4a5e', 18], ['#4a6ab0', 28]);
	assert.ok(far(goingOn({ left: covered, right: white, top: white, bottom: white }).beyond.left, white) < 40);
	const gap = edgeOf(['#3a4a90', 22], ['#ffffff', 14], ['#a14f63', 26], ['#4a6ab0', 34]);
	const hat = edgeOf(['#203050', 96]);
	assert.ok(far(goingOn({ left: gap, right: white, top: hat, bottom: white }).beyond.left, white) < 40);
	assert.ok(far(goingOn({ left: covered, right: white, top: hat, bottom: white }).beyond.left, covered) < 1e-6);
});

void test('in whole pixels a picture keeps its size on the way across, and still reaches the ends of the page', () => {
	const portrait = { width: 736, height: 1003 };
	for (const page of [{ width: 1545, height: 950 }, { width: 1237, height: 761 }, { width: 771, height: 475 }, { width: 421, height: 259 }, { width: 561, height: 903 }]) {
		for (const zoom of [100, 135]) {
			const places = Array.from({ length: 201 }, (_, step) => placePicture(portrait, page, { fit: 'contain', zoom, focusX: step / 2, focusY: step / 2 }));
			const whole = places.map((box) => inWholePixels(box, page));
			const where = `${page.width} by ${page.height} at ${zoom} %`;
			whole.forEach((box, step) => {
				for (const length of [box.x, box.y, box.width, box.height]) assert.ok(Number.isInteger(length), where);
				const { x = 0, y = 0, width = 0, height = 0 } = places[step] ?? {};
				assert.ok(Math.abs(box.x - x) <= 1 && Math.abs(box.y - y) <= 1 && Math.abs(box.width - width) <= 0.5 && Math.abs(box.height - height) <= 0.5, where);
				assert.deepEqual([box.width, box.height], [whole[0]?.width, whole[0]?.height], where);
				// No side opens that it reaches, and none closes that has some room.
				const [exact, now] = [openSides({ x, y, width, height }, page), openSides(box, page)];
				for (const side of now) assert.ok(exact.includes(side) || { left: x, right: page.width - x - width, top: y, bottom: page.height - y - height }[side] > 0, where);
				for (const side of exact) assert.ok(now.includes(side) || { left: x, right: page.width - x - width, top: y, bottom: page.height - y - height }[side] < 1.5, where);
			});
			for (const [start, length, end] of [['x', 'width', page.width], ['y', 'height', page.height]] as const) {
				assert.ok(whole[0]?.[start] === 0, where);
				const last = whole.at(-1);
				assert.equal(last && last[start] + last[length], end, where);
			}
		}
	}
	// A gap that comes from rounding is no place to go to.
	assert.deepEqual(inWholePixels({ x: 0.2, y: 0, width: 999.6, height: 500 }, { width: 1000, height: 500 }), { x: 0, y: 0, width: 1000, height: 500 });
	assert.deepEqual(inWholePixels({ x: 4, y: 7, width: 0.2, height: 0.1 }, { width: 10, height: 10 }).width, 1);
});

void test('on its way to what lies behind, a colour stays a breath of itself on a pale ground and leaves no grey in a coloured one', () => {
	const read = hexToRgb;
	const greyness = ({ r, g, b }: Rgb): number => Math.max(r, g, b) - Math.min(r, g, b);
	const bright = ({ r, g, b }: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
	const [white, sky, night, sunset] = ['#fdfdfe', '#3f90e0', '#1c1c40', '#e2557a'].map(read) as [Rgb, Rgb, Rgb, Rgb];
	// A dark jacket and red hair in front of a white wall get as bright as that, and keep what makes them blue and red.
	for (const [dark, share] of [['#1e325a', 0.77], ['#8a3040', 0.67], ['#1e325a', 0.5]] as const) {
		const lifted = towards(read(dark), white, share);
		assert.ok(Math.abs(bright(lifted) - (bright(read(dark)) + (bright(white) - bright(read(dark))) * share)) < 4, dark);
		assert.ok(greyness(lifted) > greyness(read(dark)) * 0.85, `${dark} becomes ${rgbToHex(lifted)}`);
	}
	// A cloud and a black tree go over into the sky itself, on the shortest way.
	for (const [thing, ground] of [[read('#ffffff'), sky], [read('#0a0a0c'), sunset], [read('#f7f7f4'), night]] as const) {
		for (const share of [0.3, 0.52, 0.77]) {
			const way = towards(thing, ground, share);
			assert.ok(apart(way, mix(ground, thing, share)) < 8, `${rgbToHex(thing)} on ${rgbToHex(ground)}: ${rgbToHex(way)}`);
		}
		assert.ok(apart(towards(thing, ground, 1), ground) < 8);
	}
	// The glow of a sunset does not get brown in the night above it.
	const glow = towards(read('#ffb060'), night, 0.77);
	assert.ok(glow.b > glow.g * 0.75 && apart(glow, mix(night, read('#ffb060'), 0.77)) < 2, rgbToHex(glow));
	// Nothing happens without a share of it, and to what has the colour of the ground already.
	for (const color of ['#1e325a', '#ffb060', '#808080'].map(read)) {
		assert.ok(apart(towards(color, sky, 0), color) < 1e-9 && apart(towards(color, color, 0.7), color) < 1e-9);
		// Grey on grey is a matter of brightness alone, and there is no level that a channel cannot have.
		for (const ground of [read('#7f7f7f'), white, night]) for (const level of Object.values(towards(color, ground, 0.9))) assert.ok(level >= 0 && level <= 255);
	}
	// From one color to the next it goes without a jump, also where something gets brighter than its ground or paler.
	const path = Array.from({ length: 256 }, (_, step) => towards(mix(read('#fff0d0'), read('#201040'), step / 255), sky, 0.7));
	path.slice(1).forEach((color, step) => assert.ok(apart(color, path[step] ?? color) < 4, `step ${step}: ${apart(color, path[step] ?? color).toFixed(1)}`));
});

void test('the line along which a picture fades sways gently, and never leaves its bounds', () => {
	const steps = Array.from({ length: 1001 }, (_, step) => sway(step / 1000));
	assert.ok(steps.every((value) => Math.abs(value) <= 1));
	assert.ok(Math.max(...steps) > 0.5 && Math.min(...steps) < -0.5, 'it can be seen');
	// Nowhere so steep that it would look like a tooth, and it turns a few times on the way down a page.
	const slopes = steps.slice(1).map((value, index) => value - (steps[index] ?? 0));
	assert.ok(Math.max(...slopes.map(Math.abs)) < 0.03, String(Math.max(...slopes.map(Math.abs))));
	const turns = slopes.filter((slope, index) => index > 0 && slope * (slopes[index - 1] ?? 0) < 0).length;
	assert.ok(turns >= 4 && turns <= 20, String(turns));
});

void test('the picture fades into what lies beside it, no further than there is room for', () => {
	const page = { width: 1545, height: 950 };
	for (const fill of ['extend', 'mirror', 'color'] as const) {
		const lengths = Array.from({ length: 200 }, (_, room) => fadeLength(fill, page, 700, room));
		lengths.forEach((length, room) => assert.ok(length <= room * 3 + 1e-9, `${fill}: ${length} for ${room}`));
		// Without a jump when a page gets a little wider, and as soft as it gets where there is room.
		lengths.slice(1).forEach((length, index) => assert.ok(length >= (lengths[index] ?? 0) && length - (lengths[index] ?? 0) <= 3 + 1e-9));
		assert.ok((lengths.at(-1) ?? 0) > 80, fill);
	}
	assert.ok(fadeLength('extend', page, 100, 900) <= 30, 'most of a small picture stays as it is');
});

void test('a colour of the user\'s own fades in only as far as it goes with the picture', () => {
	const white = hexToRgb('#fdfdfe');
	assert.equal(kinship(hexToRgb('#ffffff'), white), 1);
	for (const color of ['#14233f', '#c02020', '#000000']) assert.equal(kinship(hexToRgb(color), white), 0, color);
	// Nothing jumps while a colour is chosen.
	const greys = Array.from({ length: 256 }, (_, level) => kinship({ r: level, g: level, b: level }, white));
	greys.slice(1).forEach((value, index) => assert.ok(value >= (greys[index] ?? 0) && value - (greys[index] ?? 0) < 0.05, `${index}`));
});

void test('only settings that change the picture ask for a new one', () => {
	const source = (glass: Partial<PageGlass>): string => JSON.stringify(pictureSource({ ...defaultPageGlass(), source: 'image', image: 'a.png', ...glass }, 'app://a.png', true));
	const cover = source({});
	assert.equal(source({ fill: 'color', fillColor: '#ff0000' }), cover);
	assert.notEqual(source({ focusX: 10 }), cover);
	assert.notEqual(source({ zoom: 120 }), cover);
	const whole = source({ fit: 'contain' });
	assert.notEqual(whole, cover);
	assert.equal(source({ fit: 'contain', fillColor: '#ff0000' }), whole);
	assert.notEqual(source({ fit: 'contain', fill: 'mirror' }), whole);
	assert.notEqual(source({ fit: 'contain', fill: 'color', fillColor: '#ff0000' }), source({ fit: 'contain', fill: 'color' }));
	// A built-in wallpaper is drawn to fit, and one without a file gives way to it.
	assert.equal(source({ source: 'scene', zoom: 200 }), source({ source: 'scene' }));
	assert.deepEqual(pictureSource({ ...defaultPageGlass(), source: 'image', zoom: 200 }, null, false), { scene: 'ribbons', dark: false });
});
