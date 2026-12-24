/** Puts an entry last and drops the oldest ones beyond `limit`. */
export function keepRecent<K, V>(entries: Map<K, V>, key: K, value: V, limit: number): void {
	entries.delete(key);
	entries.set(key, value);
	for (const oldest of entries.keys()) {
		if (entries.size <= limit) break;
		entries.delete(oldest);
	}
}
