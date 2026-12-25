/**
 * The optics of one glass panel: where its edge is, how the edge bends what is
 * behind it, and where it catches the light. All of it is plain arithmetic, so
 * it runs once per bake and can be tested without a canvas.
 */

export interface LensShape {
	x: number;
	y: number;
	width: number;
	height: number;
	radius: number;
}

export interface EdgePoint {
	/** Distance to the edge in px. Positive inside the panel. */
	depth: number;
	/** Unit vector that points out of the panel. */
	nx: number;
	ny: number;
}

/** Above 2 the corner starts more gently than a circle does. */
const CORNER_EXPONENT = 2.5;
/**
 * Such a corner reaches further into the corner of its box than a quarter of a circle does. A circle with this share of
 * its radius reaches exactly as far, and lies outside the glass everywhere else. So an outline with corners that round
 * has all of the glass in it, which one with the radius of the panel has not.
 */
export const ROUND_AROUND = (1 - 2 ** (-1 / CORNER_EXPONENT)) / (1 - Math.SQRT1_2);
/** Refractive index of ordinary glass. */
const GLASS_INDEX = 1.5;
/** The light comes from the upper left. A unit vector that points towards it. */
export const LIGHT = { x: -0.55, y: -0.835 } as const;

/**
 * Where a point lies on the edge of a panel. The answer goes into three numbers that the caller keeps, in the order
 * of `EdgePoint`. A drawing asks for every pixel of every edge, and an object for each of them was more for the
 * collector than everything else in a drawing together.
 */
export function edgeAt(shape: LensShape, x: number, y: number, into: Float64Array): void {
	const halfWidth = shape.width / 2;
	const halfHeight = shape.height / 2;
	const radius = Math.min(shape.radius, halfWidth, halfHeight);
	const dx = x - (shape.x + halfWidth);
	const dy = y - (shape.y + halfHeight);
	const signX = dx < 0 ? -1 : 1;
	const signY = dy < 0 ? -1 : 1;
	const qx = Math.abs(dx) - (halfWidth - radius);
	const qy = Math.abs(dy) - (halfHeight - radius);
	if (qx <= 0 || qy <= 0) {
		const horizontal = qx > qy;
		into[0] = radius - Math.max(qx, qy);
		into[1] = horizontal ? signX : 0;
		into[2] = horizontal ? 0 : signY;
		return;
	}
	const reach = (qx ** CORNER_EXPONENT + qy ** CORNER_EXPONENT) ** (1 / CORNER_EXPONENT);
	const gx = (qx / reach) ** (CORNER_EXPONENT - 1);
	const gy = (qy / reach) ** (CORNER_EXPONENT - 1);
	const slope = Math.hypot(gx, gy) || 1;
	into[0] = (radius - reach) / slope;
	into[1] = (gx / slope) * signX;
	into[2] = (gy / slope) * signY;
}

/**
 * How far a ray moves sideways on its way through the bent edge, as a share of
 * the glass thickness. `position` runs from 0 at the edge to 1 where the glass
 * becomes flat. The profile is a rounded step, steep outside and level inside.
 */
export function bend(position: number): number {
	if (position >= 1) return 0;
	const rest = 1 - Math.max(position, 1e-4);
	const height = (1 - rest ** 4) ** 0.25;
	const slope = rest ** 3 / height ** 3;
	const incoming = Math.atan(slope);
	const refracted = Math.asin(Math.sin(incoming) / GLASS_INDEX);
	return Math.tan(incoming - refracted);
}

/** `bend` for evenly spaced positions, since every edge pixel needs it. */
export function bendTable(steps: number): Float32Array {
	return Float32Array.from({ length: steps + 1 }, (_, index) => bend(index / steps));
}

/** Brightness of the edge line, 0 to 1: strongest where the edge faces the light, and again on the far side. */
export function glint(nx: number, ny: number): number {
	const facing = nx * LIGHT.x + ny * LIGHT.y;
	return facing > 0 ? 0.18 + 0.82 * facing ** 1.6 : 0.18 + 0.5 * (-facing) ** 3;
}

export function smoothstep(from: number, to: number, value: number): number {
	const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return share * share * (3 - 2 * share);
}
