import type { SchemeColors } from '../settings/model';
import { rgbToHex } from '../style/color';
import type { SettingsContext } from './context';

export type Scheme = 'light' | 'dark';
export type ColorRole = keyof SchemeColors;

/** Obsidian's default, for the scheme that is not showing. */
const USUAL_ACCENT = '#8a5cf5';

/** The colour a picker starts from while its row follows the theme. */
export function themeColor({ app, plugin: { engine } }: SettingsContext, scheme: Scheme, role: ColorRole): string {
	if (role !== 'accent') return rgbToHex(engine.riskContext().themes[scheme][role]);
	return (app.isDarkMode() === (scheme === 'dark') && engine.accentColor()) || USUAL_ACCENT;
}
