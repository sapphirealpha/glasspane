import { normalizePath, type Vault } from 'obsidian';

/** Listed plugins that also take over the window material or the glass styling, or lay a picture of their own behind the panes. */
export const CONFLICTING_PLUGINS: Readonly<Record<string, string>> = {
	'absolutely-glass-acrylic': 'AbsolutelyGlass Acrylic',
	'better-live-background': 'Better Live Background',
	'fluent-windows-native': 'Fluent 2 Windows Native',
	'frutiger-liquid-glass': 'Frutiger Liquid Glass',
	'glass-shelf': 'Glass Shelf Companion',
	lacewing: 'Lacewing Window Transparency',
	'lucent-glass-studio': 'Lucent Glass Studio',
	'neon-amber-glass-companion': 'Neon Amber Glass Companion',
	'obsidian-electron-window-tweaker': 'Electron Window Tweaker',
	'prism-glass': 'PrismGlass',
	'pseudo-mica': 'Pseudo Mica',
	'rim-glass': 'Rim Glass',
	'tahoe-glass': 'Tahoe Glass',
	'top-strip-acrylic': 'Top Strip Acrylic',
	'translucent-bg': 'Translucent BG',
	vitrine: 'Vitrine',
};

export function conflictsAmong(enabledIds: unknown): string[] {
	if (!Array.isArray(enabledIds)) return [];
	return enabledIds.flatMap((id) => (typeof id === 'string' && Object.hasOwn(CONFLICTING_PLUGINS, id) ? [CONFLICTING_PLUGINS[id] ?? id] : []));
}

/** Names of enabled plugins that fight over the same surfaces. */
export async function findConflicts(vault: Vault): Promise<string[]> {
	const path = normalizePath(`${vault.configDir}/community-plugins.json`);
	try {
		if (!(await vault.adapter.exists(path))) return [];
		return conflictsAmong(JSON.parse(await vault.adapter.read(path)));
	} catch (error) {
		console.warn('Glasspane: could not check for conflicting plugins', error);
		return [];
	}
}
