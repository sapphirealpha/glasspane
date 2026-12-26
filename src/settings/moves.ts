import type { GlasspaneData, Look } from './model';

/** Where `path` leads to after a file or a folder was renamed or moved. */
export function moved(path: string, from: string, to: string): string {
	if (path === from) return to;
	return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
}

/** Keeps the wallpaper of the window pointing at a picture that was renamed or moved. Returns the same look when it was not. */
export function followWallpaper(look: Look, from: string, to: string): Look {
	const image = moved(look.wallpaper.image, from, to);
	return image === look.wallpaper.image ? look : { ...look, wallpaper: { ...look.wallpaper, image } };
}

/** The same for the look in use and the saved ones. Returns the same data when no picture in them has moved. */
export function followLooks(data: GlasspaneData, from: string, to: string): GlasspaneData {
	const look = followWallpaper(data.look, from, to);
	let changed = look !== data.look;
	const saved = data.saved.map((one) => {
		const kept = followWallpaper(one.look, from, to);
		if (kept === one.look) return one;
		changed = true;
		return { ...one, look: kept };
	});
	return changed ? { ...data, look, saved } : data;
}
