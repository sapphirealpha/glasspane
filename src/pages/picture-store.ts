import type { PageGlass, PageScene } from '../settings/model';
import { sheet } from './bake';
import { framePicture, type Framing } from './framing';
import { SCENES } from './scenes';

export type PictureSource = { scene: PageScene; dark: boolean } | { url: string; framing: Framing };

/** Loads and draws wallpapers at the size of a page. Keeps the last few, because a slider asks for the same one again and again. */

const KEPT_SHEETS = 3;
const KEPT_IMAGES = 2;
/** After this time without a drawing their memory is given back. */
const RELEASE_AFTER_MS = 15_000;

/** Only what the drawing depends on, so that settings without a say in it do not ask for a new one. */
export function framingOf({ fit, zoom, focusX, focusY, fill, fillColor }: PageGlass): Framing {
	const beside = fit === 'contain' ? { fill, fillColor: fill === 'color' ? fillColor : null } : { fill: 'extend' as const, fillColor: null };
	return { fit, zoom, focusX, focusY, ...beside };
}

export function pictureSource(glass: PageGlass, url: string | null, dark: boolean): PictureSource {
	return glass.source === 'image' && url !== null ? { url, framing: framingOf(glass) } : { scene: glass.scene, dark };
}

export class PictureStore {
	private readonly sheets = new Map<string, HTMLCanvasElement>();
	private readonly images = new Map<string, Promise<HTMLImageElement | null>>();
	/** Files whose failure is in the console already. */
	private readonly reported = new Set<string>();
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
			drawn = framePicture(image, width, height, source.framing);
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

	/** The picture as it is in its file. Null when it cannot be shown. */
	load(url: string): Promise<HTMLImageElement | null> {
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
			// Without a size there is no telling where on the page it would lie.
			return image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null;
		} catch (error) {
			// Every drawing tries again, and there are many while a slider is dragged.
			if (!this.reported.has(url)) console.warn('Glasspane: the page wallpaper could not be read', error);
			this.reported.add(url);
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
