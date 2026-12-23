/**
 * Counts starts that never reached a usable interface. If the look itself makes
 * the app hang or crash, the third attempt comes up without it.
 */

const KEY = 'glasspane-unfinished-starts';
const MAX_UNFINISHED = 2;

export interface LocalStore {
	loadLocalStorage(key: string): unknown;
	saveLocalStorage(key: string, data: unknown): void;
}

export class BootGuard {
	constructor(private readonly store: LocalStore) {}

	/** Call first thing on load. Returns true when the look should stay off. */
	begin(): boolean {
		const stored = this.store.loadLocalStorage(KEY);
		const unfinished = typeof stored === 'number' && stored > 0 ? stored : 0;
		if (unfinished >= MAX_UNFINISHED) return true;
		this.store.saveLocalStorage(KEY, unfinished + 1);
		return false;
	}

	/** Call once the interface has proven usable, or when the user chooses to try again. */
	succeed(): void {
		this.store.saveLocalStorage(KEY, null);
	}
}
