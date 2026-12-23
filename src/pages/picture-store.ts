import type { PageGlass, PageScene } from '../settings/model';
import { sheet } from './bake';
import { SCENES } from './scenes';

export type PictureSource = { scene: PageScene; dark: boolean } | { url: string };

/** Loads and draws wallpapers at the size of a page. Keeps the last few, because a slider asks for the same one again and again. */

const KEPT_SHEETS = 3;
const KEPT_IMAGES = 2;
/** After this time without a drawing their memory is given back. */
const RELEASE_AFTER_MS = 15_000;

function cropped(image: HTMLImageElement, width: number, height: number): HTMLCanvasElement {
	const paint = sheet(width, height);
	const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
	const drawnWidth = image.naturalWidth * scale;
	const drawnHeight = image.naturalHeight * scale;
	paint.imageSmoothingQuality = 'high';
	paint.drawImage(image, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
	return paint.canvas;
}

export function pictureSource(glass: PageGlass, url: string | null, dark: boolean): PictureSource {
	return glass.source === 'image' && url !== null ? { url } : { scene: glass.scene, dark };
}

export class PictureStore {
	private readonly sheets = new Map<string, HTMLCanvasElement>();
	private readonly images = new Map<string, Promise<HTMLImageElement | null>>();
	private releaseTimer: number | null = null;

	/** Resolves to null when an image cannot be shown. */
	async get(source: PictureSource, width: number, height: number): Promise<HTMLCanvasElement | null> {
		const key = JSON.stringify([source, width, height]);
		const known = this.sheets.get(key);
		if (known) {
			this.keep(this.sheets, key, known, KEPT_SHEETS);
			return known;
		}
		let drawn: HTMLCanvasElement;
		if ('scene' in source) {
			const paint = sheet(width, height);
			SCENES[source.scene](paint, width, height, source.dark);
			drawn = paint.canvas;
		} else {
			const image = await this.load(source.url);
			if (!image) return null;
			drawn = cropped(image, width, height);
		}
		this.keep(this.sheets, key, drawn, KEPT_SHEETS);
		return drawn;
	}

	clear(): void {
		if (this.releaseTimer !== null) window.clearTimeout(this.releaseTimer);
		this.releaseTimer = null;
		this.sheets.clear();
		this.images.clear();
	}

	private load(url: string): Promise<HTMLImageElement | null> {
		const known = this.images.get(url);
		if (known) return known;
		const loading = this.decode(url);
		this.keep(this.images, url, loading, KEPT_IMAGES);
		void loading.then((image) => {
			// A file that is still being written or synced deserves another try.
			if (!image && this.images.get(url) === loading) this.images.delete(url);
		});
		return loading;
	}

	private async decode(url: string): Promise<HTMLImageElement | null> {
		try {
			const image = new Image();
			image.src = url;
			await image.decode();
			// Throws for an SVG with embedded HTML, whose pixels the browser does not give back.
			const probe = sheet(1, 1);
			probe.drawImage(image, 0, 0, 1, 1);
			probe.getImageData(0, 0, 1, 1);
			// An SVG without a size of its own cannot be cropped to the page.
			return image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null;
		} catch (error) {
			console.warn('Glasspane: the page wallpaper could not be read', error);
			return null;
		}
	}

	/** Puts an entry last and drops the oldest ones. */
	private keep<T>(entries: Map<string, T>, key: string, value: T, limit: number): void {
		if (this.releaseTimer !== null) window.clearTimeout(this.releaseTimer);
		this.releaseTimer = window.setTimeout(() => this.clear(), RELEASE_AFTER_MS);
		entries.delete(key);
		entries.set(key, value);
		for (const oldest of entries.keys()) {
			if (entries.size <= limit) break;
			entries.delete(oldest);
		}
	}
}
