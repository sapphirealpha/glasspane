import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILTIN_WALLPAPERS, FLOATING_REGIONS, PERFORMANCE_LEVELS, REGION_IDS } from '../src/settings/model';
import { CARET_CLASS } from '../src/pages/caret';
import { INKED_CLASS } from '../src/pages/drawn-views';
import { ADAPTED_CLASS, AWAY_CLASS, CAPSULE_CLASS, CROSSED_CLASS, DEEP_CLASS, FIRM_CLASS, LIGHT_TEXT_CLASS, OPTION_CLASSES, OWN_ACCENT_CLASS, OWN_TEXT_CLASS, PAGE_CLASS, PAGE_VARS, PART_CLASS, READY_CLASS, SHARED_CLASS, SIDE_CLASS, TURNED_CLASS, WINDOW_CLASS } from '../src/pages/glass-pane';
import { contrast, hexToRgb, luminance, mix, type Rgb } from '../src/style/color';
import { BUILTIN_EXTREMES, compileLook, kebab, type CompiledLook } from '../src/style/compile';
import { FAINT_THEME, change, environment, lookVariants, withOpacity, glassLook } from './support/environment';
import { AROUND, ASKED, RULES, blocksAround, bodyCondition, parseRules, variablesDefined, variablesRead, wallpaperStops, type Rule } from './support/stylesheet';

/** compile.ts and styles.css only meet through names, so nothing but these tests notices when they drift apart. */

interface Case extends CompiledLook {
	dark: boolean;
}

const CASES: Case[] = lookVariants().flatMap((look) =>
	PERFORMANCE_LEVELS.flatMap((performance) =>
		[false, true].map((dark) => ({ dark, ...compileLook(look, environment({ dark, performance, wallpaperUrl: 'app://local/a.png' })) })),
	),
);

/** Classes the app sets itself, such as is-fullscreen, may be there or not. */
function isDecidedHere(name: string): boolean {
	return name.startsWith('gp-') || name.startsWith('theme-');
}

function canApply(rule: Rule, present: ReadonlySet<string>): boolean {
	return rule.selectors.some((selector) => {
		const { needs, refuses } = bodyCondition(selector) ?? { needs: [], refuses: [] };
		return needs.filter(isDecidedHere).every((name) => present.has(name)) && !refuses.some((name) => present.has(name));
	});
}

function classesOnBody({ classes, dark }: Case): Set<string> {
	return new Set([...classes, dark ? 'theme-dark' : 'theme-light']);
}

/** These are set on the page itself, so only rules about a page may read them. */
function isPageVariable(rule: Rule, name: string): boolean {
	return (PAGE_VARS as readonly string[]).includes(name) && rule.selectors.every((selector) => selector.includes(`.${PAGE_CLASS}`));
}

void test('page glass and the stylesheet agree on names', () => {
	const used = new Set(RULES.flatMap((rule) => rule.selectors.flatMap((selector) => Array.from(selector.matchAll(/\.(gp-(?:page|graph)[\w-]*)/g), ([, name = '']) => name))));
	for (const name of [PAGE_CLASS, READY_CLASS, TURNED_CLASS, FIRM_CLASS, ADAPTED_CLASS, LIGHT_TEXT_CLASS, DEEP_CLASS, CROSSED_CLASS, OWN_ACCENT_CLASS, OWN_TEXT_CLASS, AWAY_CLASS, INKED_CLASS, CARET_CLASS, WINDOW_CLASS, PART_CLASS, SIDE_CLASS, SHARED_CLASS, CAPSULE_CLASS, ...Object.values(OPTION_CLASSES), 'gp-page-backdrop', 'gp-page-ground', 'gp-page-wall', 'gp-page-strip', 'gp-page-dialog', 'gp-page-framer']) {
		assert.ok(used.delete(name), `${name} has no rule`);
	}
	assert.deepEqual(Array.from(used), []);
	const read = new Set(RULES.flatMap((rule) => variablesRead(rule.declarations).map(({ name }) => name)));
	assert.deepEqual(PAGE_VARS.filter((name) => !read.has(name)), []);
});

void test('a page in the colours of the wallpaper names the whole palette that plugins take colours from', () => {
	const adapted = RULES.filter(({ selectors }) => selectors.includes(`body.glasspane .workspace-leaf-content.${PAGE_CLASS}.${ADAPTED_CLASS}`)).map(({ declarations }) => declarations).join(';');
	const named = (name: string): string | undefined => new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([^;]+)`).exec(adapted)?.[1];
	const steps = ['00', '05', '10', '20', '25', '30', '35', '40', '50', '60', '70', '100'];
	assert.deepEqual(steps.filter((step) => !named(`--color-base-${step}`)), []);
	// Each step has more of the text in it than the one before, as in the app.
	const share = (value: string): number => {
		const other = /^var\((--background-[\w-]+)\)$/.exec(value)?.[1];
		if (other) return share(named(other) ?? '');
		return value === 'var(--gp-page-paper)' ? 0 : value === 'var(--gp-page-text)' ? 100 : Number(/var\(--gp-page-text\) (\d+)%/.exec(value)?.[1]);
	};
	const shares = steps.map((step) => share(named(`--color-base-${step}`) ?? ''));
	shares.slice(1).forEach((value, index) => assert.ok(value > (shares[index] ?? 0), `${steps[index + 1]}: ${shares.join(' ')}`));
	for (const name of ['--mono-rgb-0', '--mono-rgb-100', '--menu-background', '--modal-background', '--prompt-background', '--suggestion-background']) assert.ok(named(name), name);
});

void test('every class that can be emitted has a rule', () => {
	const styled = new Set(RULES.flatMap((rule) => rule.selectors.flatMap((selector) => bodyCondition(selector)?.needs ?? [])));
	const emitted = new Set(CASES.flatMap(({ classes }) => classes));
	assert.deepEqual(Array.from(emitted).filter((name) => !styled.has(name)), []);
});

void test('every rule can take effect', () => {
	const known = CASES.map(classesOnBody);
	const dead = RULES.filter((rule) => !known.some((present) => canApply(rule, present)));
	assert.deepEqual(
		dead.map((rule) => rule.selectors[0]),
		[],
	);
});

void test('rules find every variable they read, in every look they apply to', () => {
	const missing = new Set<string>();
	for (const current of CASES) {
		const present = classesOnBody(current);
		const active = RULES.filter((rule) => canApply(rule, present));
		const known = new Set([...Object.keys(current.vars), ...active.flatMap((rule) => variablesDefined(rule.declarations))]);
		for (const rule of active) {
			for (const { name, hasFallback } of variablesRead(rule.declarations)) {
				if (!hasFallback && !known.has(name) && !isPageVariable(rule, name)) missing.add(`${name} in ${rule.selectors[0] ?? ''}`);
			}
		}
	}
	assert.deepEqual(Array.from(missing), []);
});

void test('a filter on something of the app that shows a picture does not take the mouse from what lies in front of it', () => {
	// The app has an empty canvas for the mouse in front of the frame that a graph is painted in. A filter makes a layer of its
	// own of the frame and lifts it over that canvas, and then nothing in the graph can be dragged or clicked any more.
	const lifted = RULES.filter(({ selectors, declarations }) => selectors.some((selector) => /(iframe|canvas|video|img)$/.test(selector.trim())) && /(^|[;\s])(filter|backdrop-filter|transform|will-change|opacity|isolation|mix-blend-mode|perspective|contain|z-index)\s*:/.test(declarations));
	assert.ok(lifted.length > 0, 'the rule for the frame of a graph is gone, and this test with it');
	for (const { selectors, declarations } of lifted) {
		// The canvases of the plugin itself lie behind everything, and take no part in this.
		if (selectors.every((selector) => /\.gp-page-(ground|backdrop|wall|strip)/.test(selector))) continue;
		assert.match(declarations, /pointer-events\s*:\s*none/, selectors.join(', '));
	}
});

/**
 * Where the selector goes on after the attribute that ends at `from`: null if that element is what the rule styles, or
 * the text that follows if the rule goes on to something inside or beside it.
 */
function afterAttribute(written: string, from: number): string | null {
	const selector = unquoted(written);
	let at = from;
	while (at < selector.length) {
		const char = selector[at] ?? '';
		if (char === '(' || char === '[') {
			// The rest of this element: skip what is in brackets.
			let depth = 0;
			do {
				depth += selector[at] === '(' || selector[at] === '[' ? 1 : selector[at] === ')' || selector[at] === ']' ? -1 : 0;
				at += 1;
			} while (depth > 0 && at < selector.length);
		} else if (char === ',') {
			// One of several in brackets has ended. What counts is what follows the brackets.
			let depth = 1;
			while (depth > 0 && at < selector.length) {
				at += 1;
				depth += selector[at] === '(' ? 1 : selector[at] === ')' ? -1 : 0;
			}
			if (at >= selector.length) return null;
		} else if (/[\s>+~]/.test(char)) {
			const rest = selector.slice(at).trimStart();
			return rest === '' || rest.startsWith(')') || rest.startsWith(',') ? afterAttribute(selector, selector.length - rest.length) : rest;
		} else at += 1;
	}
	return null;
}

/** A selector without what is in quotes, where a bracket opens nothing. Every character stays where it was. */
function unquoted(selector: string): string {
	return selector.replace(/'[^']*'|"[^"]*"/g, (text) => `${text[0]}${'_'.repeat(text.length - 2)}${text[0]}`);
}

/** Where the tests for the style attribute end in a selector, in capitals or with spaces around its name as well. */
function styleTests(selector: string): number[] {
	return Array.from(unquoted(selector).matchAll(/\[\s*style\b[^\]]*\]/gi), (found) => found.index + found[0].length);
}

void test('no rule looks at the inline style of anything but what it styles', () => {
	// The app gives a sidebar another inline style in every frame while its edge is dragged, a group of tabs while a line
	// between two notes is, and a note that is read whenever more of it is laid out. For a rule like `[style] svg`, the
	// browser then goes through all that lies in the element for icons, and works out the style of each again: several
	// milliseconds in every frame. A rule that ends at the element with the attribute costs nothing there. What has to
	// reach further says so in a variable on that element, and is asked for with `@container style()`.
	const reaching = RULES.flatMap(({ selectors }) => selectors).flatMap((selector) =>
		styleTests(selector).flatMap((end) => {
			const rest = afterAttribute(selector, end);
			return rest === null ? [] : [`${selector}  (goes on with: ${rest.slice(0, 30)})`];
		}),
	);
	assert.deepEqual(reaching, []);
	assert.ok(RULES.some(({ selectors }) => selectors.some((selector) => styleTests(selector).length > 0)), 'no rule looks at a style attribute any more, and this test with it');
	// The test can tell. `nth` is which of the attributes in the selector is asked about.
	const after = (selector: string, nth = 0): string | null => {
		const end = styleTests(selector)[nth];
		assert.ok(end !== undefined, selector);
		return afterAttribute(selector, end);
	};
	// The rules that were there before.
	assert.equal(after("a mark:is([class], [style*='background']:not([style*='rgba('])) .tag"), '.tag');
	assert.equal(after("a mark:is([class], [style*='background']:not([style*='rgba('])) .tag", 1), '.tag');
	assert.equal(after("x :is(.cm-iconize-icon, .iconize-icon-in-link)[style*='color'] > svg"), '> svg');
	assert.equal(after("x font[color]:not([style*='b'], :is(mark, span)[style*='background'] font)", 1), 'font)');
	// And those that end where they look.
	assert.equal(after("x font[color]:not([style*='b'], :is(mark, span)[style*='background'] font)"), null);
	assert.equal(after('x mark:not([class], [style])'), null);
	assert.equal(after("x :is(mark[class], :is(mark, span, font)[style*='background']:not([style*='rgba(']))", 1), null);
	assert.equal(after("x mark[style*='rgba(']"), null);
	assert.equal(after("x a[style] , x b"), null, 'another selector after a comma is not what follows');
	// However the attribute is written, and whatever stands in quotes behind it.
	assert.equal(after("x span[STYLE*='color'] > svg"), '> svg');
	assert.equal(after('x span[ style ] svg'), 'svg');
	assert.equal(after('x span[style]:not([title="("]) > svg'), '> svg');
	assert.equal(after('x span[style]:not([title="("])'), null);
	// A rule inside another one would get past all of this, so there is none.
	assert.throws(() => parseRules("a[style*='color'] { > svg { color: red; } }"), /cannot be read/);
	assert.equal(parseRules('@container style(--gp-x: 1) { a > svg { color: red; } } @media (width > 1px) { b { color: red; } }').length, 2);
	assert.equal(parseRules(`a::before { content: "{"; } b[title='}'] { color: red; }`).length, 2, 'a brace in quotes is no block');
	// Nor is the attribute named around a block, as in `@scope (a[style]) { svg { … } }`. That reaches from the element
	// to what lies in it like any selector, and the browser goes through all of it for that just the same.
	assert.deepEqual(AROUND.filter((around) => styleTests(around).length > 0), []);
	assert.ok(AROUND.length > 0);
	const named = (css: string): number[] => blocksAround(css).map((around) => styleTests(around).length);
	assert.deepEqual(named("@scope (a[style*='color']) to (b) { svg { color: red; } } @media (width > 1px) { b { color: red; } }"), [1, 0]);
	assert.deepEqual(named("@scope (a[style$='A6;' i]) { svg { color: red; } }"), [1], 'a semicolon in quotes ends nothing');
});

void test('what stands in something asks it with the words that it answers with', () => {
	// What has to reach further than the element with the attribute: the element says what it is in a variable, and what
	// stands in it asks for that with `@container style()`. Nothing else here knows of the questions. One that asked for
	// another name or another value would never be answered, and one without its `not` would be answered the wrong way
	// round, and in each case words on a marker or icons would have the wrong colour without any other test failing.
	assert.deepEqual(ASKED.map(({ question }) => `@container ${question}`), AROUND.filter((around) => around.startsWith('@container')), 'a question whose block holds anything but plain rules cannot be read');
	const answers = new Set(RULES.flatMap(({ declarations }) => Array.from(declarations.matchAll(/(--gp-[\w-]+)\s*:\s*([^;]+?)\s*(?:;|$)/g), ([, name = '', value = '']) => `${name}: ${value}`)));
	for (const { question } of ASKED) {
		const asked = /style\((--gp-[\w-]+: [^)]+)\)$/.exec(question)?.[1];
		assert.ok(asked && answers.has(asked), `nothing says what "${question}" asks for`);
	}
	// Each question stands before its own rules and before no others, word for word. Under the question of another, a
	// rule would go by the wrong answer, and one that had got out from under its question would hold everywhere. The
	// words count as well: each rule has the weight that it had when it looked at the attribute itself.
	const page = 'body.glasspane .gp-page > .view-content';
	const adapted = 'body.glasspane .gp-page-adapted';
	const word = "> .view-content font[color]:is(font, font font):not([style*='background']:not([style*='rgba(']))";
	const under = Object.fromEntries(ASKED.map(({ question, rules }) => [question, rules.map(({ selectors, declarations }) => `${selectors.join(', ')} { ${declarations.trim().replace(/\s+/g, ' ')} }`)]));
	assert.deepEqual(under, {
		'style(--gp-page-ground: 1)': [`${page} mark:is(mark, .gp-same-weight.gp-same-weight) :is(.internal-link, .external-link, .footnote-link, .tag, #gp-same-weight) { color: inherit; text-shadow: none; }`],
		'not style(--gp-page-solid: 1)': [
			`${adapted}:not(.gp-page-light-text) ${word} { color: oklch(from attr(color type(<color>), currentcolor) min(l, 0.45) c h); }`,
			`${adapted}.gp-page-light-text ${word} { color: oklch(from attr(color type(<color>), currentcolor) max(l, 0.78) c h); }`,
		],
		'style(--gp-page-fitted: 1)': ['body.glasspane .gp-page-ready > .view-content :is(.cm-iconize-icon, .iconize-icon-in-link) > svg:is(svg, .gp-same-weight) { color: oklch(from currentcolor var(--gp-page-shade) min(c, var(--gp-page-vivid)) h); }'],
		'style(--gp-page-fitted: 0)': ['body.glasspane .gp-page-halo.gp-page-own-accent > .view-content :is(del, s) a > .iconize-icon-in-link > svg:is(svg, .gp-same-weight) { color: inherit; }'],
	});
	// And who answers, word for word as well. It is what has the attribute that the answer is about, on itself. An answer
	// from anything else is given for all that stands in it: every icon among red words would take the colour that is meant
	// for an icon with a colour of its own.
	const given = RULES.flatMap(({ selectors, declarations }) => {
		const said = /--gp-page-(?:ground|solid|fitted): \d/.exec(declarations)?.[0];
		return said === undefined ? [] : [[said, ...selectors]];
	});
	assert.deepEqual(given, [
		['--gp-page-ground: 1', `${page} mark:is([class], [style*='background']:not([style*='rgba(']))`],
		[
			'--gp-page-solid: 1',
			`${adapted}:not(.gp-page-light-text) > .view-content :is(mark, span, font)[style*='background']:not([style*='rgba('], [style$='A6;' i], [style$='8C' i])`,
			`${adapted}.gp-page-light-text > .view-content :is(mark[class], :is(mark, span, font)[style*='background']:not([style*='rgba(']))`,
		],
		['--gp-page-fitted: 1', "body.glasspane .gp-page-ready > .view-content :is(.cm-iconize-icon, .iconize-icon-in-link)[style*='color']"],
		['--gp-page-fitted: 0', "body.glasspane .gp-page-halo.gp-page-own-accent > .view-content :is(del, s) a > .iconize-icon-in-link[style*='color']"],
	]);
});

void test('frost filters are referenced by the names they are created with', () => {
	const referenced = new Set(RULES.flatMap((rule) => Array.from(rule.declarations.matchAll(/url\("#gp-frost-([\w-]+)"\)/g), ([, id = '']) => id)));
	assert.deepEqual(Array.from(referenced).sort(), [...FLOATING_REGIONS].sort());
});

void test('the declared extremes cover every stop of the built-in wallpapers', () => {
	const tolerance = 0.002;
	for (const name of BUILTIN_WALLPAPERS) {
		for (const dark of [false, true]) {
			const label = `${name} ${dark ? 'dark' : 'light'}`;
			const stops = wallpaperStops(name, dark);
			assert.ok(stops.length >= 3, `${label} has too few colours to be a wallpaper`);
			const [darkest, lightest] = BUILTIN_EXTREMES[name][dark ? 'dark' : 'light'];
			for (const stop of stops) {
				const light = luminance(hexToRgb(stop));
				assert.ok(light >= luminance(hexToRgb(darkest)) - tolerance, `${label}: ${stop} is darker than ${darkest}`);
				assert.ok(light <= luminance(hexToRgb(lightest)) + tolerance, `${label}: ${stop} is lighter than ${lightest}`);
			}
		}
	}
});

void test('what the stylesheet paints reaches the promised contrast', () => {
	// Extremes are picked by luminance, but colours blend per channel, so another hue can end up a hair worse.
	const tolerance = 0.05;
	const css = RULES.map((rule) => rule.declarations).join('\n');
	for (const builtin of BUILTIN_WALLPAPERS) {
		for (const dark of [false, true]) {
			const theme = FAINT_THEME[dark ? 'dark' : 'light'];
			const look = change(withOpacity(glassLook(), 0), { 'wallpaper.builtin': builtin, 'wallpaper.dim': 0 });
			const { vars } = compileLook(look, environment({ dark, theme }));
			for (const id of REGION_IDS) {
				if (id === 'tabs') continue;
				const source = new RegExp(`var\\(--gp-${kebab(id)}-tint, var\\(--background-(primary|secondary)\\)\\)`).exec(css)?.[1];
				assert.ok(source, `${id} has no surface in styles.css`);
				const surface: Rgb = source === 'primary' ? theme.background : theme.surface;
				const target = Math.min(source === 'primary' ? 4.5 : 3, contrast(theme.text, surface));
				const opacity = Number.parseFloat(vars[`--gp-${kebab(id)}-opacity`] ?? '');
				for (const stop of wallpaperStops(builtin, dark)) {
					const reached = contrast(theme.text, mix(surface, hexToRgb(stop), opacity / 100));
					assert.ok(reached >= target - tolerance, `${id} over ${builtin} ${stop} (${dark ? 'dark' : 'light'}): ${reached.toFixed(2)} of ${target.toFixed(2)}`);
				}
			}
		}
	}
});

void test('a block of code is as clear on a page whose text has crossed to the other side as on any other', () => {
	const crossed = RULES.filter(({ selectors }) => selectors.some((selector) => selector.includes(`.${CROSSED_CLASS}`)));
	const isCode = (selector: string): boolean => /\bpre\b|codeblock|\.cm-line\b(?! )/.test(selector);
	// The surface of the theme is solid, and made for the other side. Only a diagram needs it, for the colours in its picture.
	const solid = crossed.filter(({ declarations }) => declarations.includes('--gp-page-theme-paper')).flatMap(({ selectors }) => selectors);
	assert.ok(solid.some((selector) => selector.endsWith('.mermaid')));
	assert.deepEqual(solid.filter(isCode), []);
	// So every colour that the app has for code, apart from those that go by the text of the page, is fitted to the glass, in both views.
	const fitted = crossed.filter(({ declarations }) => declarations.includes('--code-keyword'));
	assert.deepEqual(fitted.flatMap(({ selectors }) => selectors), [`body.glasspane :is(.${CROSSED_CLASS} > .view-content, .claudian-zen.${CROSSED_CLASS}) :is(pre, .cm-line)`]);
	const declarations = fitted[0]?.declarations ?? '';
	for (const name of ['function', 'important', 'keyword', 'operator', 'property', 'string', 'tag', 'value']) assert.match(declarations, new RegExp(`--code-${name}: oklch\\(from var\\(--color-\\w+\\) var\\(--gp-page-shade\\)`), name);
});

void test('a chat that floats over the notes has the colours of a page', () => {
	const chat = 'body.glasspane .claudian-zen';
	const page = `body.glasspane .workspace-leaf-content.${PAGE_CLASS}`;
	// Those that every page has, and those of one whose text has crossed to the other side.
	for (const [name, state, shared] of [['--code-normal', READY_CLASS, page], ['--bold-color', CROSSED_CLASS, `${page}.${CROSSED_CLASS}`]]) {
		assert.ok(RULES.some(({ selectors, declarations }) => declarations.includes(`${name}:`) && selectors.includes(shared ?? '') && selectors.includes(`${chat}.${state}`)), name);
	}
	// None of that before its glass is there: on the ground of the theme the colours of the theme are right. Only where its pieces lie goes by the window.
	const early = RULES.flatMap(({ selectors }) => selectors).filter((selector) => selector.includes('.claudian-zen') && !/\.claudian-zen\.gp-page-|\.gp-page-window \.claudian-zen /.test(selector));
	assert.deepEqual(early, []);
});
