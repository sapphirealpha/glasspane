import type { PageGlass } from '../settings/model';

/** Starting points for a page. They set how the glass looks and leave the wallpaper and the layout alone. */

export const PAGE_STYLE_IDS = ['crystal', 'clear', 'balanced', 'frosted'] as const;
export type PageStyleId = (typeof PAGE_STYLE_IDS)[number];

type PageStyle = Pick<PageGlass, 'blur' | 'opacity' | 'refraction' | 'highlight' | 'shadow' | 'depth' | 'textShadow'>;

/**
 * Without the text shadow the veil has to carry the text alone, and over a
 * wallpaper that is bright in a dark theme, or dark in a light one, it rises to
 * about 0.6 or more whatever the style asks for. So the styles that are meant to
 * let the wallpaper through have the shadow. Frosted glass hides most of it anyway,
 * and is there for plain letters without an outline.
 */
export const PAGE_STYLES: Record<PageStyleId, PageStyle> = {
	// No blur at all: the wallpaper stays sharp, and what tells the glass apart is its thickness.
	crystal: { blur: 0, opacity: 12, refraction: 100, highlight: 90, shadow: 65, depth: 75, textShadow: true },
	clear: { blur: 5, opacity: 18, refraction: 85, highlight: 85, shadow: 45, depth: 45, textShadow: true },
	balanced: { blur: 14, opacity: 38, refraction: 60, highlight: 70, shadow: 50, depth: 30, textShadow: true },
	frosted: { blur: 32, opacity: 62, refraction: 35, highlight: 45, shadow: 40, depth: 20, textShadow: false },
};

export function styleOf(glass: PageGlass): PageStyleId | null {
	return (
		PAGE_STYLE_IDS.find((id) => {
			const style = PAGE_STYLES[id];
			return (Object.keys(style) as (keyof PageStyle)[]).every((key) => style[key] === glass[key]);
		}) ?? null
	);
}
