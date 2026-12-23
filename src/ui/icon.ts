import { addIcon, removeIcon } from 'obsidian';

export const ICON = 'glasspane';

/** The plugin's own icon: a pane of glass, and the sun behind it. Drawn for Glasspane, in the weight that the app's icons have. */
const DRAWING =
	'<g fill="none" stroke="currentColor" stroke-width="8.33" stroke-linecap="round" stroke-linejoin="round">' +
	'<rect x="12.5" y="35.4" width="52.1" height="52.1" rx="13.5"/>' +
	'<path d="M45.4 22.9a22.9 22.9 0 1 1 31.7 31.7M27.1 60.4l10.4-10.4"/></g>';

/** Makes the icon known to the app. Returns the way to take it back. */
export function lendIcon(): () => void {
	addIcon(ICON, DRAWING);
	return () => removeIcon(ICON);
}
