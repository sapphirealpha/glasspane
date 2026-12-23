/** Dotted-path access used by the settings tab, where every control is bound to a string key. */

export function getPath(target: object, path: string): unknown {
	let current: unknown = target;
	for (const key of path.split('.')) {
		if (typeof current !== 'object' || current === null || !Object.hasOwn(current, key)) return undefined;
		current = (current as Record<string, unknown>)[key];
	}
	return current;
}

/** Returns a copy with one leaf replaced. Paths that do not exist already, or lead through a list, are ignored. */
export function withPath<T extends object>(target: T, path: string, value: unknown): T {
	const [head, ...rest] = path.split('.');
	if (Array.isArray(target) || head === undefined || !Object.hasOwn(target, head)) return target;
	const child = (target as Record<string, unknown>)[head];
	if (rest.length === 0) return { ...target, [head]: value };
	if (typeof child !== 'object' || child === null) return target;
	return { ...target, [head]: withPath(child, rest.join('.'), value) };
}
