/**
 * Reads the settings without taking "cannot be opened right now" for "there are none". A sync or a virus scanner can
 * hold the file, above all while everything starts at once. The app then hands out nothing, and the first save would
 * put the defaults in the place of everything that has been set up.
 */

/** How long a start waits. Most programs are done with the file by then. */
const WAITS_MS: readonly number[] = [100, 200, 400, 800];

export type Settings = Record<string, unknown>;

export interface SettingsAccess {
	/** What the app makes of the file: the settings, or nothing when it cannot read them. */
	load(): Promise<unknown>;
	/** The text in the file, empty when there is no file. Fails while the file cannot be opened. */
	read(): Promise<string>;
	/** Keeps a copy of what a damaged file holds. */
	setAside(text: string): Promise<void>;
	wait(ms: number): Promise<void>;
}

export function isSettings(value: unknown): value is Settings {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function holdsSettings(text: string): boolean {
	try {
		return isSettings(JSON.parse(text));
	} catch {
		return false;
	}
}

export class SettingsFile {
	private held = false;

	constructor(private readonly access: SettingsAccess) {}

	/** There is a file, and nobody knows yet what is in it. Nothing may be written until that has been read. */
	get isHeld(): boolean {
		return this.held;
	}

	/** The settings, or null when there are none that can be used. */
	async open(waits = WAITS_MS): Promise<Settings | null> {
		for (let tries = 0; ; tries++) {
			const settings = await this.access.load();
			if (isSettings(settings)) {
				this.held = false;
				return settings;
			}
			const text = await this.access.read().catch(() => null);
			if (text !== null && !holdsSettings(text)) {
				if (text.trim()) await this.access.setAside(text);
				this.held = false;
				return null;
			}
			// It cannot be opened, or could not a moment ago.
			this.held = true;
			const wait = waits[tries];
			if (wait === undefined) return null;
			await this.access.wait(wait);
		}
	}
}
