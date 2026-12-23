import type { TFile } from 'obsidian';

const EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp', 'svg']);

export function isImage(file: TFile): boolean {
	return EXTENSIONS.has(file.extension.toLowerCase());
}
