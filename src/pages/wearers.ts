/** Every class of a page begins with this. */
const PREFIX = 'gp-page';

/** Elements of the app that wear the classes of a page together, and lose them when they leave. */
export class Wearers {
	private elements: readonly HTMLElement[] = [];
	private names: readonly string[] = [];

	/** Who wears them. Those who are new get them at once. */
	are(elements: readonly HTMLElement[]): void {
		this.keepOnly(elements);
		this.elements = elements;
		for (const element of elements) put(element, this.names);
	}

	/** Takes everything off all others. */
	keepOnly(elements: readonly HTMLElement[]): void {
		for (const element of this.elements) if (!elements.includes(element)) put(element, []);
		this.elements = this.elements.filter((element) => elements.includes(element));
	}

	/** What they wear, and nothing else that belongs to a page. */
	wear(names: readonly string[]): void {
		this.names = names;
		for (const element of this.elements) put(element, names);
	}

	/** Takes everything off, and forgets who they were. Someone else may dress them now. */
	leave(): void {
		this.wear([]);
		this.elements = [];
	}
}

function put(element: HTMLElement, names: readonly string[]): void {
	for (const name of Array.from(element.classList)) if (name.startsWith(PREFIX) && !names.includes(name)) element.classList.remove(name);
	element.classList.add(...names);
}
