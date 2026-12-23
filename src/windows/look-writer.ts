import type { CompiledLook } from '../style/compile';
import { applyFrostFilters, removeFrostFilters } from './frost-filter';

/** Writes a compiled look to one document, and can take every trace of it back out. */

const VAR_PREFIX = '--gp-';

function ownClasses(body: HTMLElement): string[] {
	return Array.from(body.classList).filter((name) => name === 'glasspane' || name.startsWith('gp-'));
}

function ownVars(body: HTMLElement): string[] {
	return Array.from(body.style).filter((name) => name.startsWith(VAR_PREFIX));
}

/**
 * Compares with the DOM instead of remembering, because the app rewrites the body of
 * other windows. Writes only differences: an observer on the body calls this again.
 */
export function writeLook(doc: Document, look: CompiledLook): void {
	const { body } = doc;
	const wanted = new Set(look.classes);
	const stale = ownClasses(body).filter((name) => !wanted.has(name));
	if (stale.length > 0) body.classList.remove(...stale);
	const missing = look.classes.filter((name) => !body.classList.contains(name));
	if (missing.length > 0) body.classList.add(...missing);
	for (const name of ownVars(body)) if (!(name in look.vars)) body.style.removeProperty(name);
	for (const [name, value] of Object.entries(look.vars)) {
		if (body.style.getPropertyValue(name) !== value) body.style.setProperty(name, value);
	}
	applyFrostFilters(doc, look.frost);
}

export function clearLook(doc: Document): void {
	const { body } = doc;
	const classes = ownClasses(body);
	if (classes.length > 0) body.classList.remove(...classes);
	for (const name of ownVars(body)) body.style.removeProperty(name);
	removeFrostFilters(doc);
}
