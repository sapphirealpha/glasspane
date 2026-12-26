import type { PageGlass, PagePicture } from '../settings/model';

/**
 * A page can have another picture of the user's own for dark mode, with a place and a size of its own. The rest of the
 * plugin knows nothing of that: it gets the glass with the picture that is shown.
 */

const PICTURE_KEYS = ['image', 'zoom', 'focusX', 'focusY'] as const satisfies readonly (keyof PagePicture)[];

/** Whether the picture for dark mode is the one that shows. */
export function showsDark({ source, dark }: PageGlass, isDark: boolean): boolean {
	return isDark && source === 'image' && dark !== null;
}

/** The glass with the picture that shows in this mode. */
export function shownGlass(glass: PageGlass, isDark: boolean): PageGlass {
	return showsDark(glass, isDark) ? { ...glass, ...glass.dark } : glass;
}

/** Puts changes to the glass that shows back to where they belong: those of the picture go to the one for this mode. */
export function withShown(glass: PageGlass, values: Partial<PageGlass>, isDark: boolean): PageGlass {
	const next = { ...glass, ...values };
	if (!showsDark(next, isDark) || !next.dark) return next;
	const { image, zoom, focusX, focusY } = glass;
	const picture = Object.fromEntries(PICTURE_KEYS.flatMap((key) => (values[key] === undefined ? [] : [[key, values[key]]]))) as Partial<PagePicture>;
	return { ...next, image, zoom, focusX, focusY, dark: { ...next.dark, ...picture } };
}

/** The other picture, which shows in the other mode. Null where there is only one. */
export function hiddenPicture(glass: PageGlass, isDark: boolean): PagePicture | null {
	const { source, dark, image, zoom, focusX, focusY } = glass;
	if (source !== 'image' || !dark) return null;
	return isDark ? { image, zoom, focusX, focusY } : dark;
}

/** Moves the picture that does not show in this mode. */
export function withHidden(glass: PageGlass, focus: Pick<PagePicture, 'focusX' | 'focusY'>, isDark: boolean): PageGlass {
	return isDark || !glass.dark ? { ...glass, ...focus } : { ...glass, dark: { ...glass.dark, ...focus } };
}
