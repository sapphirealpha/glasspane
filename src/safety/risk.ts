import { REGION_IDS, VISIBILITY_TARGETS, type Look, type SchemePair } from '../settings/model';
import { contrast, hexToRgb, type Rgb } from '../style/color';
import type { ThemeColors } from '../style/compile';

/** Below this ratio text is close to invisible. */
const UNREADABLE = 2;

export interface RiskContext {
	themes: SchemePair<ThemeColors>;
	/** False where asking for native glass only leads to the wallpaper fallback. */
	nativeAvailable: boolean;
}

/** True when going from `before` to `after` could leave someone unable to find their way back. */
export function isRisky(before: Look, after: Look, { themes, nativeAvailable }: RiskContext): boolean {
	if (VISIBILITY_TARGETS.some((id) => after.visibility[id] === 'hide' && before.visibility[id] !== 'hide')) return true;
	if (nativeAvailable && after.glass.mode === 'native' && before.glass.mode !== 'native') return true;
	// Both schemes count: the system may switch to the other one hours later.
	return (['light', 'dark'] as const).some((scheme) => {
		const known = unreadableSurfaces(before, scheme, themes[scheme]);
		return unreadableSurfaces(after, scheme, themes[scheme]).some((name) => !known.includes(name));
	});
}

/** Named one by one, so that a surface that was already unreadable does not hide a new one. */
function unreadableSurfaces(look: Look, scheme: keyof SchemePair<unknown>, theme: ThemeColors): string[] {
	const colors = look.colors[scheme];
	const text = colors.text ? hexToRgb(colors.text) : theme.text;
	const surfaces: [string, Rgb][] = [
		['background', colors.background ? hexToRgb(colors.background) : theme.background],
		['surface', colors.surface ? hexToRgb(colors.surface) : theme.surface],
	];
	if (look.glass.mode !== 'off') {
		for (const id of REGION_IDS) {
			const { enabled, tint } = look.regions[id];
			if (enabled && tint[scheme]) surfaces.push([id, hexToRgb(tint[scheme])]);
		}
	}
	return surfaces.filter(([, color]) => contrast(text, color) < UNREADABLE).map(([name]) => name);
}
