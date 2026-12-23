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
export const RULES: readonly Rule[] = parseRules(readFileSync('styles.css', 'utf8'));

function parseRules(css: string): Rule[] {
	const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
	// Only innermost blocks match, so rules inside @media are found like any other.
	return Array.from(plain.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, prelude = '', declarations = '']) => ({
		selectors: splitSelectors(prelude),
		declarations,
	}));
}

function splitSelectors(prelude: string): string[] {
	const parts = [''];
	let depth = 0;
	for (const char of prelude.trim().replace(/\s+/g, ' ')) {
		if (char === '(') depth += 1;
		if (char === ')') depth -= 1;
		if (char === ',' && depth === 0) parts.push('');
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
