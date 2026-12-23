import type { Look } from '../settings/model';

/**
 * Real window glass through Electron's BrowserWindow. Obsidian does not document
 * this access, so everything that touches it lives in this file, every call is
 * guarded, and the rest of the plugin works without it.
 */

interface NativeWindow {
	setBackgroundColor?(color: string): void;
	setBackgroundMaterial?: (material: 'none' | 'acrylic' | 'mica' | 'tabbed') => void;
	setVibrancy?: (material: string | null) => void;
	isDestroyed?(): boolean;
}

export type NativeProblem = 'linux' | 'windows-version' | 'installer' | 'frame' | 'access';

export type NativeSupport = { ok: true } | { ok: false; problem: NativeProblem };

/** Windows 11 22H2, the first build with system backdrops. */
const MIN_WINDOWS_BUILD = 22621;
/** Older versions paint the window black after maximizing. */
const MIN_ELECTRON = 38;

const CLEAR = '#00000000';

export interface HostFacts {
	platform: string;
	systemVersion: string;
	electronVersion: string;
	hasWindow: boolean;
	nativeFrame: boolean;
}

/** Pure so that every combination can be tested. */
export function judgeSupport(facts: HostFacts): NativeSupport {
	if (facts.platform !== 'win32' && facts.platform !== 'darwin') return { ok: false, problem: 'linux' };
	if (!facts.hasWindow) return { ok: false, problem: 'access' };
	if (facts.platform === 'darwin') return { ok: true };
	const build = Number(facts.systemVersion.split('.')[2]);
	if (!(build >= MIN_WINDOWS_BUILD)) return { ok: false, problem: 'windows-version' };
	if (!(Number.parseInt(facts.electronVersion, 10) >= MIN_ELECTRON)) return { ok: false, problem: 'installer' };
	if (facts.nativeFrame) return { ok: false, problem: 'frame' };
	return { ok: true };
}

function nativeWindow(win: Window): NativeWindow | null {
	const candidate = (win as Window & { electronWindow?: unknown }).electronWindow;
	return typeof candidate === 'object' ? candidate : null;
}

/** Electron adds this to the renderer's process object; Node's typings do not know it. */
function systemVersion(): string {
	const host = process as NodeJS.Process & { getSystemVersion?: () => string };
	return host.getSystemVersion?.() ?? '';
}

export function nativeSupport(win: Window = window): NativeSupport {
	const host = nativeWindow(win);
	const mac = process.platform === 'darwin';
	return judgeSupport({
		platform: process.platform,
		systemVersion: systemVersion(),
		electronVersion: process.versions.electron ?? '',
		hasWindow: typeof (mac ? host?.setVibrancy : host?.setBackgroundMaterial) === 'function',
		nativeFrame: !win.document.body.classList.contains('is-frameless'),
	});
}

/** Remembers what each window shows, since Electron cannot be asked and repeated calls flicker. */
export class WindowMaterial {
	private readonly applied = new WeakMap<Window, string>();

	/** Returns false when the system refused, so the caller can fall back. */
	apply(win: Window, glass: Look['glass']): boolean {
		const mac = process.platform === 'darwin';
		// The app's own translucency setting replaces the macOS material through the same call.
		const appTranslucent = win.document.body.classList.contains('is-translucent');
		const key = mac ? `${glass.macMaterial}|${appTranslucent}` : glass.windowsMaterial;
		if (this.applied.get(win) === key) return true;
		const host = nativeWindow(win);
		if (!host || host.isDestroyed?.()) return false;
		try {
			// The material goes first: if it fails, the window has not been touched yet.
			if (mac) host.setVibrancy?.(glass.macMaterial);
			else host.setBackgroundMaterial?.(glass.windowsMaterial);
			host.setBackgroundColor?.(CLEAR);
			this.applied.set(win, key);
			return true;
		} catch (error) {
			console.error('Glasspane: the window material could not be applied', error);
			return false;
		}
	}

	/** Call after the look's classes changed, so that the opaque theme background can be read back. */
	restore(win: Window): void {
		if (!this.applied.has(win) || win.closed) return;
		this.applied.delete(win);
		const host = nativeWindow(win);
		if (!host || host.isDestroyed?.()) return;
		try {
			if (process.platform === 'darwin') {
				// The app's own translucency setting uses the same call; hand the window back to it.
				const appTranslucent = win.document.body.classList.contains('is-translucent');
				host.setVibrancy?.(appTranslucent ? 'sidebar' : null);
				if (appTranslucent) return;
			} else {
				host.setBackgroundMaterial?.('none');
			}
			// Switching the material off resets the background to white, which would flash in dark themes.
			host.setBackgroundColor?.(opaqueBackground(win));
		} catch (error) {
			console.error('Glasspane: the window material could not be restored', error);
		}
	}
}

function opaqueBackground(win: Window): string {
	const channels = win.getComputedStyle(win.document.body).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
	const fallback = win.document.body.classList.contains('theme-dark') ? '#1e1e1e' : '#ffffff';
	if (!channels) return fallback;
	return `#${channels.slice(1).map((value) => Number(value).toString(16).padStart(2, '0')).join('')}`;
}
