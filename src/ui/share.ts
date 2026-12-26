import { Notice } from 'obsidian';

/** Long enough for the download to have started. */
const REVOKE_DELAY_MS = 10_000;

/** Puts a text on the clipboard and says how that went. */
export async function copyText(el: HTMLElement, text: string, said: { copied: string; failed: string }): Promise<void> {
	try {
		// The clipboard only accepts text from the focused window, and settings have a window of their own.
		await el.win.navigator.clipboard.writeText(text);
		new Notice(said.copied);
	} catch (error) {
		console.error('Glasspane: the text could not be copied', error);
		new Notice(said.failed);
	}
}

export function downloadText(el: HTMLElement, name: string, text: string): void {
	const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
	const link = el.createEl('a', { href: url, attr: { download: name } });
	link.click();
	link.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/** Replaces what Windows and macOS do not allow in file names. */
export function fileName(name: string): string {
	return `${name.replace(/[\\/:*?"<>|]/g, '-')}.glasspane.json`;
}
