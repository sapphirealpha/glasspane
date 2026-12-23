import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canMove, colorsBeside, commonColor, dragFocus, fadeLength, firstFocus, kinship, openSides, placePicture, switchFocus, type Box, type Framing, type Sample, type Side, type Size } from '../src/pages/framing';
import { pictureSource } from '../src/pages/picture-store';
import { defaultPageGlass, type PageGlass } from '../src/settings/model';
import { hexToRgb, rgbToHex, type Rgb } from '../src/style/color';

const PORTRAIT: Size = { width: 736, height: 1003 };
const PANORAMA: Size = { width: 3000, height: 1000 };
const PAGES: Size[] = [
	{ width: 1200, height: 800 },
	{ width: 500, height: 900 },
	{ width: 736, height: 1003 },
];

const placed = (picture: Size, page: Size, framing: Partial<Framing> = {}): Box => placePicture(picture, page, { fit: 'cover', zoom: 100, focusX: 50, focusY: 50, ...framing });
const near = (one: number, other: number): boolean => Math.abs(one - other) < 1e-6;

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
	const [wide, narrow] = [{ width: 1236, height: 760 }, { width: 500, height: 900 }];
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
