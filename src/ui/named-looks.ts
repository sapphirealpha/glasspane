import { t } from '../i18n';
import { MAX_NAME_LENGTH, type Look, type SavedLook } from '../settings/model';
import { BUILTIN_LOOKS } from '../settings/presets';
import { sanitizeLook } from '../settings/sanitize';

export interface NamedLook {
	name: string;
	look: Look;
}

export function namedLooks(saved: readonly SavedLook[]): NamedLook[] {
	return [...saved, ...BUILTIN_LOOKS.map(({ id, look }) => ({ name: t(`look.${id}`), look }))];
}

/** Two looks are the same when their fingerprints match. The sanitizer fixes the order of the keys. */
export function fingerprint(look: Look): string {
	return JSON.stringify(sanitizeLook(look));
}

export function nameOf(look: Look, saved: readonly SavedLook[]): string | null {
	const wanted = fingerprint(look);
	return namedLooks(saved).find((candidate) => fingerprint(candidate.look) === wanted)?.name ?? null;
}

/** Adds a number where a name is taken, because rows in a settings page are told apart by name. */
export function uniqueName(name: string, taken: readonly string[]): string {
	if (!taken.includes(name)) return name;
	for (let number = 2; ; number += 1) {
		const suffix = ` ${number}`;
		const candidate = Array.from(name).slice(0, MAX_NAME_LENGTH - suffix.length).join('').trimEnd() + suffix;
		if (!taken.includes(candidate)) return candidate;
	}
}
