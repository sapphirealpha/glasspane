import { readFileSync } from 'node:fs';

/** Just enough CSS reading to hold styles.css against the code that drives it. */

export interface Rule {
	selectors: string[];
	declarations: string;
}

/** Classes that the <body> part of a selector asks for or rules out. */
export interface BodyCondition {
	needs: string[];
	refuses: string[];
}

export interface VariableUse {
	name: string;
	hasFallback: boolean;
}

/** The test runner starts every test in the project root. */
const PLAIN = readFileSync('styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

export const RULES: readonly Rule[] = parseRules(PLAIN);

/**
 * What the stylesheet asks an element about with `@container`, as written, and the rules that stand under each
 * question. Those are in `RULES` like any other, where nothing says that they hold only if the answer is yes.
 */
export const ASKED: readonly { question: string; rules: readonly Rule[] }[] = Array.from(PLAIN.matchAll(/@container\s+([^{]+?)\s*\{((?:[^{}]+\{[^{}]*\})*)\s*\}/g), ([, question = '', inside = '']) => ({ question, rules: parseRules(inside) }));

/** What stands before the block of every rule that begins with an @: its name and what it is about. */
export function blocksAround(plain: string): string[] {
	// What stands in quotes ends nothing, as in `[style$='A6;' i]`.
	return Array.from(plain.matchAll(/@[\w-]+(?:'[^'\n]*'|"[^"\n]*"|[^{};'"])*(?=\{)/g), ([around]) => around.trim());
}

export const AROUND: readonly string[] = blocksAround(PLAIN);

export function parseRules(written: string): Rule[] {
	// A brace in quotes opens nothing and closes nothing.
	const plain = written.replace(/'[^'\n]*'|"[^"\n]*"/g, (text) => text.replace(/[{}]/g, '_'));
	// Only innermost blocks match, so rules inside @media are found like any other. What holds them has to begin with
	// an @, though. A selector that stands inside the rule of another one means something else than it says by itself,
	// and every test here that reads selectors would be wrong about it.
	for (const [, around = ''] of plain.replace(/[^{}]+\{[^{}]*\}/g, '').matchAll(/([^{}]+)\{/g)) {
		if (!around.trim().startsWith('@')) throw new Error(`A rule inside the rule "${around.trim()}" cannot be read`);
	}
	return Array.from(plain.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, prelude = '', declarations = '']) => ({
		selectors: splitSelectors(prelude),
		declarations,
	}));
}

function splitSelectors(prelude: string): string[] {
	const parts = [''];
	let depth = 0;
	let quote = '';
	for (const char of prelude.trim().replace(/\s+/g, ' ')) {
		// A bracket in a quoted value, as in [style*='rgba('], opens nothing.
		if (quote !== '') quote = char === quote ? '' : quote;
		else if (char === "'" || char === '"') quote = char;
		else if (char === '(') depth += 1;
		else if (char === ')') depth -= 1;
		if (char === ',' && depth === 0 && quote === '') parts.push('');
		else parts[parts.length - 1] += char;
	}
	return parts.map((part) => part.trim());
}

/** Null when the selector does not start at the <body> the plugin marks. */
export function bodyCondition(selector: string): BodyCondition | null {
	const compound = /^body\.glasspane(?:\([^)]*\)|[^\s>+~(])*/.exec(selector)?.[0];
	if (compound === undefined) return null;
	const classes = (text: string): string[] => Array.from(text.matchAll(/\.([\w-]+)/g), ([, name = '']) => name);
	const refuses = Array.from(compound.matchAll(/:not\(([^)]*)\)/g), ([, inner = '']) => classes(inner)).flat();
	return { needs: classes(compound.replace(/:not\([^)]*\)/g, '')), refuses };
}

export function variablesRead(declarations: string): VariableUse[] {
	return Array.from(declarations.matchAll(/var\(\s*(--gp-[\w-]+)\s*([,)])/g), ([, name = '', end]) => ({ name, hasFallback: end === ',' }));
}

export function variablesDefined(declarations: string): string[] {
	return Array.from(declarations.matchAll(/(?:^|[;\s])(--gp-[\w-]+)\s*:/g), ([, name = '']) => name);
}

export function hexColors(declarations: string): string[] {
	return Array.from(declarations.matchAll(/#[0-9a-f]{6}\b/gi), ([color]) => color.toLowerCase());
}

/** The colours a built-in wallpaper is drawn with. */
export function wallpaperStops(name: string, dark: boolean): string[] {
	const selector = `body.glasspane.gp-wall-${name}${dark ? '.theme-dark' : ''}`;
	return RULES.filter((rule) => rule.selectors.includes(selector)).flatMap((rule) => hexColors(rule.declarations));
}
