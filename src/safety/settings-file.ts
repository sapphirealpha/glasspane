/**
 * Reads the settings without taking "cannot be opened right now" for "there are none". A sync or a virus scanner can
 * hold the file, above all while everything starts at once. The app then hands out nothing, and the first save would
 * put the defaults in the place of everything that has been set up. The app is just as quiet when it cannot write, so
 * whoever saves here is told whether that has worked.
 */

/** How long a start waits. Most programs are done with the file by then. */
const WAITS_MS: readonly number[] = [100, 200, 400, 800];

export type Settings = Record<string, unknown>;

export interface SettingsAccess {
	/** What the app makes of the file: the settings, or nothing when it cannot read them. */
	load(): Promise<unknown>;
	/** The text in the file, or null when there is no file. Fails while the file cannot be opened. */
	read(): Promise<string | null>;
	/** Writes the file. The app keeps it to itself when that does not work. */
	store(settings: object): Promise<void>;
	wait(ms: number): Promise<void>;
}

function isSettings(value: unknown): value is Settings {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function settingsIn(text: string): Settings | null {
	try {
		const value: unknown = JSON.parse(text);
		return isSettings(value) ? value : null;
	} catch {
		return null;
	}
}

export class SettingsFile {
	private held = false;
	private spoiled: string | null = null;

	constructor(private readonly access: SettingsAccess) {}

	/** There is a file, and nobody knows yet what is in it. Nothing may be written until that has been read. */
	get isHeld(): boolean {
		return this.held;
	}

	/** What was in the file when it was opened last, if that was not settings. Empty when it had nothing in it. */
	get damaged(): string | null {
		return this.spoiled;
	}

	/** The settings, or null when there is no file, when it is damaged, or when it is still held after the last wait. */
	async open(waits = WAITS_MS): Promise<Settings | null> {
		this.spoiled = null;
		for (let tries = 0; ; tries++) {
			this.held = true;
			const settings = await this.access.load();
			// Undefined while it cannot be opened.
			const text = isSettings(settings) ? null : await this.access.read().catch(() => undefined);
			if (text === null) {
				this.held = false;
				return isSettings(settings) ? settings : null;
			}
			const wait = waits[tries];
			if (wait === undefined) {
				// Free again in this very moment is as good as held: the next one who asks gets the settings.
				if (text === undefined || settingsIn(text)) return null;
				this.held = false;
				this.spoiled = text.trim() ? text : '';
				return null;
			}
			// Half a file can be one that is still being written.
			await this.access.wait(wait);
		}
	}

	/** Writes the settings, and looks whether they have arrived. */
	async save(settings: object): Promise<boolean> {
		try {
			await this.access.store(settings);
			return JSON.stringify(settingsIn((await this.access.read()) ?? '')) === JSON.stringify(settings);
		} catch (error) {
			console.error('Glasspane: the settings could not be saved', error);
			return false;
		}
	}
}
