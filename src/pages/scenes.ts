import type { PageScene } from '../settings/model';

/**
 * Wallpapers drawn in code. Glass only shows on a picture with edges to bend,
 * which the smooth gradients of the window wallpapers do not have.
 */

type Paint = CanvasRenderingContext2D;
type Drawing = (paint: Paint, width: number, height: number, dark: boolean) => void;

/** The same numbers every time, so that a scene never changes between two bakes. */
function randomizer(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state * 16807) % 2147483647;
		return state / 2147483647;
	};
}

function fillGradient(paint: Paint, line: [number, number, number, number], stops: readonly string[], width: number, height: number): void {
	const gradient = paint.createLinearGradient(line[0] * width, line[1] * height, line[2] * width, line[3] * height);
	stops.forEach((color, index) => gradient.addColorStop(index / (stops.length - 1), color));
	paint.fillStyle = gradient;
}

const ribbons: Drawing = (paint, width, height, dark) => {
	const sky = dark ? ['#0b1038', '#2a1b63', '#5a1f66'] : ['#cfe8ff', '#e6dcff', '#ffe3e0'];
	const bands: readonly [string, string][] = dark
		? [['#3f6bff', '#1a2a86'], ['#7b4dff', '#2c1a78'], ['#d14bd8', '#5a1c74'], ['#ff5f8f', '#7a1f58'], ['#f08a52', '#a02f4b'], ['#eeb066', '#b84a3a']]
		: [['#8fc7ff', '#5b93f5'], ['#a9b4ff', '#7b7cf0'], ['#d3a8ff', '#a873ea'], ['#ffa9d0', '#ee6fa8'], ['#ffc3a0', '#ff8a7a'], ['#ffe3a6', '#ffb46b']];
	fillGradient(paint, [0, 0, 1, 1], sky, width, height);
	paint.fillRect(0, 0, width, height);
	bands.forEach(([bright, deep], index) => {
		const share = index / (bands.length - 1);
		const edge = (x: number): number =>
			height * (0.2 + share * 0.62) +
			Math.sin((x / width) * (3.1 + share * 1.6) + index * 1.15) * height * (0.13 - share * 0.03) -
			(x / width - 0.5) * height * 0.32;
		paint.save();
		paint.shadowColor = dark ? 'rgb(0 0 0 / 45%)' : 'rgb(70 40 110 / 28%)';
		paint.shadowBlur = height * 0.05;
		paint.shadowOffsetY = -height * 0.012;
		paint.beginPath();
		paint.moveTo(-width * 0.1, height * 1.2);
		for (let step = -10; step <= 110; step += 2) paint.lineTo((step / 100) * width, edge((step / 100) * width));
		paint.lineTo(width * 1.1, height * 1.2);
		paint.closePath();
		fillGradient(paint, [0.1, share * 0.5, 0.75, 0.55 + share * 0.6], [bright, deep], width, height);
		paint.fill();
		paint.restore();
	});
};

const ridge: Drawing = (paint, width, height, dark) => {
	const random = randomizer(7);
	fillGradient(paint, [0, 0, 0, 0.9], dark ? ['#10163f', '#4b3585', '#d06a86', '#ffbd84'] : ['#6fb4ee', '#b6d9f7', '#ffe6cf', '#ffcfa6'], width, height);
	paint.fillRect(0, 0, width, height);
	if (dark) {
		for (let star = 0; star < 240; star++) {
			paint.fillStyle = `rgb(255 255 255 / ${Math.round(30 + random() * 70)}%)`;
			paint.beginPath();
			paint.arc(random() * width, random() * height * 0.5, height * (0.0007 + random() * 0.0016), 0, Math.PI * 2);
			paint.fill();
		}
	}
	paint.fillStyle = dark ? '#f0a878' : '#fffaf0';
	paint.beginPath();
	paint.arc(width * 0.72, height * 0.29, height * 0.075, 0, Math.PI * 2);
	paint.fill();
	const layers: readonly [string, number, number][] = dark
		? [['#8f5088', 0.6, 0.15], ['#5b3a7a', 0.71, 0.12], ['#342a60', 0.82, 0.1], ['#16173a', 0.93, 0.07]]
		: [['#a9c4dc', 0.6, 0.15], ['#7ea6c4', 0.71, 0.12], ['#4f83a3', 0.82, 0.1], ['#2c5f7d', 0.93, 0.07]];
	for (const [color, base, relief] of layers) {
		paint.fillStyle = color;
		paint.beginPath();
		paint.moveTo(0, height);
		paint.lineTo(0, height * base);
		for (let x = 0; x < width; ) {
			x += width * (0.02 + random() * 0.06);
			paint.lineTo(x, height * (base - random() * relief * (random() > 0.4 ? 1.4 : 0.3)));
		}
		paint.lineTo(width, height);
		paint.closePath();
		paint.fill();
	}
};

const orbs: Drawing = (paint, width, height, dark) => {
	const random = randomizer(29);
	fillGradient(paint, [0, 0, 1, 1], dark ? ['#0d1230', '#1d2b5c', '#3a1d55'] : ['#e4f1ff', '#d5e4ff', '#f4dcf3'], width, height);
	paint.fillRect(0, 0, width, height);
	const colors: readonly [string, string, string][] = dark
		? [['#7cc4f5', '#2d6cf0', '#0d2266'], ['#f5a6d6', '#d6409f', '#4d0f4b'], ['#f5c67e', '#e87a35', '#6b1f2b'], ['#8fe8ca', '#1c9c8b', '#083f4f']]
		: [['#ffffff', '#7db9ff', '#3f77e0'], ['#ffffff', '#ff9fcf', '#d95a9c'], ['#ffffff', '#ffc98a', '#ee8748'], ['#ffffff', '#8fe3cf', '#2fa38f']];
	const places: readonly [number, number, number][] = [
		[0.08, 0.2, 0.2], [0.36, 0.06, 0.11], [0.64, 0.17, 0.15], [0.93, 0.12, 0.2], [0.2, 0.62, 0.13],
		[0.5, 0.5, 0.2], [0.8, 0.55, 0.13], [0.03, 0.93, 0.2], [0.35, 0.9, 0.15], [0.66, 0.92, 0.19], [0.97, 0.86, 0.17],
	];
	places.forEach(([x, y, size], index) => {
		const [light, body, shade] = colors[index % colors.length] ?? ['#ffffff', '#888888', '#222222'];
		const radius = size * height * (0.92 + random() * 0.16);
		const ball = paint.createRadialGradient(x * width - radius * 0.35, y * height - radius * 0.42, radius * 0.05, x * width, y * height, radius);
		ball.addColorStop(0, light);
		ball.addColorStop(0.42, body);
		ball.addColorStop(1, shade);
		paint.save();
		paint.shadowColor = dark ? 'rgb(0 0 0 / 50%)' : 'rgb(40 60 120 / 25%)';
		paint.shadowBlur = radius * 0.35;
		paint.shadowOffsetY = radius * 0.16;
		paint.fillStyle = ball;
		paint.beginPath();
		paint.arc(x * width, y * height, radius, 0, Math.PI * 2);
		paint.fill();
		paint.restore();
	});
};

const dunes: Drawing = (paint, width, height, dark) => {
	fillGradient(paint, [0, 0, 0, 0.6], dark ? ['#071a2c', '#1c4a63', '#d98a5b'] : ['#8fd0ee', '#d3eef6', '#ffe9c9'], width, height);
	paint.fillRect(0, 0, width, height);
	const crests: readonly [string, string, number][] = dark
		? [['#b5643f', '#7a3a35', 0.42], ['#94492f', '#5a2730', 0.56], ['#6f3029', '#3b1826', 0.71], ['#4a1f22', '#20101c', 0.86]]
		: [['#f6cf9b', '#e5a772', 0.42], ['#efb981', '#d58f5e', 0.56], ['#e2a06a', '#bd744b', 0.71], ['#cd8553', '#9c5a3b', 0.86]];
	crests.forEach(([sunny, shaded, base], index) => {
		const crest = (share: number): number => height * (base + Math.sin(share * 4.2 + index * 2.1) * 0.075 + Math.sin(share * 9 + index) * 0.018);
		const trace = (offset: number): void => {
			paint.beginPath();
			paint.moveTo(0, height);
			for (let step = 0; step <= 100; step += 1) paint.lineTo((step / 100) * width, crest(step / 100) + offset * (1 + Math.sin(step / 9 + index * 2)));
			paint.lineTo(width, height);
			paint.closePath();
		};
		paint.fillStyle = sunny;
		trace(0);
		paint.fill();
		paint.fillStyle = shaded;
		trace(height * 0.055);
		paint.fill();
	});
};

const lights: Drawing = (paint, width, height, dark) => {
	const random = randomizer(113);
	fillGradient(paint, [0, 0, 0.4, 1], dark ? ['#070b18', '#14213d', '#2b1a3a'] : ['#f2f4fb', '#dfe7f6', '#f6e3e6'], width, height);
	paint.fillRect(0, 0, width, height);
	const colors = dark ? ['255 183 94', '255 120 120', '120 200 255', '255 226 160', '180 140 255'] : ['255 170 80', '255 120 150', '90 160 250', '250 205 90', '160 120 240'];
	for (let index = 0; index < 90; index++) {
		const color = colors[Math.floor(random() * colors.length)] ?? '255 255 255';
		const x = random() * width;
		const y = height * (0.12 + random() * 0.86);
		const radius = height * (0.012 + random() ** 2 * 0.075);
		const strength = Math.round((dark ? 16 : 22) + random() * 34);
		paint.fillStyle = `rgb(${color} / ${strength}%)`;
		paint.strokeStyle = `rgb(${color} / ${Math.min(95, strength + 34)}%)`;
		// A share of the height like everything else here, so that a draft at half the size has rings half as wide.
		paint.lineWidth = Math.max(height * 0.0014, radius * 0.06);
		paint.beginPath();
		paint.arc(x, y, radius, 0, Math.PI * 2);
		paint.fill();
		paint.stroke();
	}
};

export const SCENES: Record<PageScene, Drawing> = { ribbons, ridge, orbs, dunes, lights };
