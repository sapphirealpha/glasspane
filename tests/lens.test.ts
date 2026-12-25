import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROUND_AROUND, bend, bendTable, edgeAt as edgeInto, glint, smoothstep, type EdgePoint, type LensShape } from '../src/pages/lens';

const PANEL: LensShape = { x: 20, y: 40, width: 400, height: 300, radius: 30 };
const near = (actual: number, expected: number, tolerance: number, label = ''): void =>
	assert.ok(Math.abs(actual - expected) <= tolerance, `${label} ${actual} is not ${expected}`);

/** The three numbers that the function leaves behind, by their names. */
function edgeAt(shape: LensShape, x: number, y: number): EdgePoint {
	const numbers = new Float64Array(3);
	edgeInto(shape, x, y, numbers);
	const [depth = NaN, nx = NaN, ny = NaN] = numbers;
	return { depth, nx, ny };
}

void test('depth is measured from the nearest straight edge', () => {
	assert.deepEqual(edgeAt(PANEL, 25, 190), { depth: 5, nx: -1, ny: 0 });
	assert.deepEqual(edgeAt(PANEL, 410, 190), { depth: 10, nx: 1, ny: 0 });
	assert.deepEqual(edgeAt(PANEL, 220, 43), { depth: 3, nx: 0, ny: -1 });
	assert.deepEqual(edgeAt(PANEL, 220, 345), { depth: -5, nx: 0, ny: 1 });
});

void test('every answer overwrites all of the one before it', () => {
	// The drawing asks with the same three numbers for every pixel, straight edges and corners in turn.
	const numbers = new Float64Array(3);
	const asked: [number, number][] = [[21, 41], [25, 190], [21, 41], [220, 43], [419, 339], [410, 190], [220, 345]];
	for (const [x, y] of asked) {
		edgeInto(PANEL, x, y, numbers);
		assert.deepEqual(Array.from(numbers), Object.values(edgeAt(PANEL, x, y)), `${x},${y}`);
	}
});

void test('corners are cut off and point outwards on the diagonal', () => {
	const corner = edgeAt(PANEL, 21, 41);
	assert.ok(corner.depth < 0, 'the tip of the corner lies outside');
	near(corner.nx, -Math.SQRT1_2, 1e-9);
	near(corner.ny, -Math.SQRT1_2, 1e-9);
});

void test('depth has no jump where a corner begins', () => {
	const start = PANEL.x + PANEL.radius;
	for (const y of [40, 45, 60]) near(edgeAt(PANEL, start - 1e-6, y).depth, edgeAt(PANEL, start + 1e-6, y).depth, 1e-3, `at y ${y}`);
});

void test('the direction always has length one', () => {
	for (let x = 0; x < 440; x += 7) {
		for (let y = 20; y < 360; y += 7) {
			const { nx, ny } = edgeAt(PANEL, x, y);
			near(Math.hypot(nx, ny), 1, 1e-9, `${x},${y}`);
		}
	}
});

void test('a radius larger than the panel makes a capsule', () => {
	const capsule: LensShape = { x: 0, y: 0, width: 100, height: 40, radius: 500 };
	assert.equal(edgeAt(capsule, 50, 20).depth, 20);
	assert.ok(edgeAt(capsule, 1, 1).depth < 0);
});

void test('the bend is strongest at the edge and gone where the glass is flat', () => {
	assert.equal(bend(1), 0);
	assert.equal(bend(2), 0);
	const table = bendTable(64);
	assert.equal(table.length, 65);
	for (let index = 1; index < table.length; index++) {
		assert.ok((table[index] ?? 1) <= (table[index - 1] ?? 0) + 1e-7, `rises at ${index}`);
	}
	// At grazing incidence, glass with an index of 1.5 turns a ray by 90 - 41.8 degrees.
	near(bend(0), Math.tan(Math.PI / 2 - Math.asin(1 / 1.5)), 0.02);
});

void test('light falls from the upper left and comes back at the lower right', () => {
	const topLeft = glint(-Math.SQRT1_2, -Math.SQRT1_2);
	const bottomRight = glint(Math.SQRT1_2, Math.SQRT1_2);
	const topRight = glint(Math.SQRT1_2, -Math.SQRT1_2);
	assert.ok(topLeft > bottomRight && bottomRight > topRight);
	for (let angle = 0; angle < 360; angle += 5) {
		const value = glint(Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180));
		assert.ok(value > 0 && value <= 1, `${angle} gives ${value}`);
	}
});

void test('smoothstep stays between its ends', () => {
	assert.deepEqual([-1, 0, 0.5, 1, 2].map((value) => smoothstep(0, 1, value)), [0, 0, 0.5, 1, 1]);
});

void test('an outline with corners that round has all of the glass in it, and meets it at the tip of the corner', () => {
	for (const radius of [8, 16, 30, 60]) {
		const shape = { x: 0, y: 0, width: 400, height: 300, radius };
		const round = radius * ROUND_AROUND;
		// Along the corner of that outline, from the upper edge round to the left one, degree by degree.
		const depths = Array.from({ length: 91 }, (_, degree) => {
			const angle = (degree * Math.PI) / 180;
			return edgeAt(shape, round - round * Math.sin(angle), round - round * Math.cos(angle)).depth;
		});
		assert.ok(depths.every((depth) => depth <= 1e-9), `a radius of ${radius}: none of the outline lies in the glass`);
		assert.ok(Math.abs(depths[45] ?? 1) < 1e-9, 'and the middle of its corner lies on the edge of it');
		// A quarter of a circle with the radius of the panel itself cuts the tip of the corner off.
		const tip = radius * (1 - Math.SQRT1_2);
		assert.ok(edgeAt(shape, tip, tip).depth > radius * 0.05);
	}
});
