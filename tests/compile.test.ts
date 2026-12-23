import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	FLOATING_REGIONS,
	GLASS_MODES,
	PERFORMANCE_LEVELS,
	READABILITY_LEVELS,
	REGION_IDS,
	type Look,
	type RegionId,
} from '../src/settings/model';
import { sanitizeLook } from '../src/settings/sanitize';
import { BLACK, WHITE, contrast, mix } from '../src/style/color';
import { compileLook, cssUrl, kebab, type CompileEnv, type CompiledLook } from '../src/style/compile';
import { FAINT_THEME, USUAL_THEME, change, environment, fullyChangedLook, lookVariants, withOpacity, glassLook } from './support/environment';

function* environments(): Generator<CompileEnv> {
	for (const dark of [false, true]) {
		for (const theme of [USUAL_THEME, FAINT_THEME]) {
			for (const performance of PERFORMANCE_LEVELS) {
				for (const nativeAvailable of [true, false]) {
					for (const reduceTransparency of [false, true]) {
						for (const readability of READABILITY_LEVELS) {
							yield environment({ dark, theme: theme[dark ? 'dark' : 'light'], performance, nativeAvailable, reduceTransparency, readability });
						}
					}
				}
			}
		}
	}
}

const MATRIX_LOOKS: Look[] = GLASS_MODES.flatMap((mode) =>
	[
		glassLook(),
		withOpacity(glassLook(), 0),
		fullyChangedLook(),
		change(glassLook(), { 'regions.editor.enabled': false, 'regions.menus.enabled': false }),
		change(glassLook(), { 'wallpaper.kind': 'gradient' }),
	].map((look) => change(look, { 'glass.mode': mode })),
);

function forEveryCase(check: (look: Look, env: CompileEnv, compiled: CompiledLook, label: string) => void): void {
	MATRIX_LOOKS.forEach((look, index) => {
		for (const env of environments()) {
			const { dark, performance, nativeAvailable, reduceTransparency, readability } = env;
			const label = `look ${index}, ${JSON.stringify({ dark, performance, nativeAvailable, reduceTransparency, readability })}`;
			check(look, env, compileLook(look, env), label);
		}
	});
}

function opacityOf(compiled: CompiledLook, id: RegionId): number {
	return Number.parseFloat(compiled.vars[`--gp-${kebab(id)}-opacity`] ?? '');
}

function assertWellFormed({ classes, vars }: CompiledLook, label: string): void {
	assert.equal(new Set(classes).size, classes.length, `${label}: a class is listed twice`);
	for (const name of classes) assert.match(name, /^(glasspane|gp-[a-z0-9]+(-[a-z0-9]+)*)$/, label);
	for (const [name, value] of Object.entries(vars)) {
		assert.match(name, /^--gp-[a-z0-9]+(-[a-z0-9]+)*$/, label);
		assert.match(value, /\S/, `${label}: ${name} is empty`);
		assert.doesNotMatch(value, /NaN|undefined|null|Infinity|\[object/, `${label}: ${name}`);
		assert.doesNotMatch(value, /[;{}\\\n]/, `${label}: ${name}`);
	}
}

void test('nothing leaves the gp- namespace', () => {
	forEveryCase((_look, _env, compiled, label) => assertWellFormed(compiled, label));
	for (const look of lookVariants()) assertWellFormed(compileLook(look, environment({ wallpaperUrl: 'app://local/a.png' })), 'variant');
});

void test('hostile settings still compile to well-formed output', () => {
	const values = ['x y', 'gp-x"; }', '#fff; }', Number.NaN, Number.MAX_VALUE, -5, null, {}, ['a']];
	const paths = [
		'glass.mode',
		'glass.saturation',
		'wallpaper.kind',
		'wallpaper.builtin',
		'wallpaper.fit',
		'wallpaper.gradient.from',
		'wallpaper.gradient.angle',
		'regions.editor.opacity',
		'regions.editor.tint.light',
		'shape.density',
		'shape.outline',
		'colors.light.accent',
		'type.textFont',
		'type.lineHeight',
		'visibility.ribbon',
	];
	for (const path of paths) {
		for (const value of values) {
			assertWellFormed(compileLook(sanitizeLook(change(glassLook(), { [path]: value })), environment()), `${path} = ${JSON.stringify(value)}`);
		}
	}
});

void test('the mode follows the look, the system and the device', () => {
	forEveryCase((look, env, { mode }, label) => {
		if (env.reduceTransparency) assert.equal(mode, 'off', label);
		else if (look.glass.mode === 'native' && !env.nativeAvailable) assert.equal(mode, 'wallpaper', label);
		else assert.equal(mode, look.glass.mode, label);
	});
});

void test('without glass there is no trace of it', () => {
	forEveryCase((_look, _env, compiled, label) => {
		if (compiled.mode !== 'off') return;
		const glass = compiled.classes.filter((name) => /^gp-(glass|native|wallpaper|blur|frost|wall-.*|r-.*)$/.test(name));
		assert.deepEqual(glass, [], label);
		assert.equal(compiled.frost, null, label);
		assert.deepEqual(compiled.raised, {}, label);
	});
});

void test('turning glass off keeps colours, fonts, shapes and visibility', () => {
	const kept = (mode: string): string[] =>
		compileLook(change(fullyChangedLook(), { 'glass.mode': mode }), environment()).classes.filter((name) =>
			/^gp-(c|font|text|line|corners|cards|density|fade)/.test(name),
		);
	assert.ok(kept('off').length > 10);
	assert.deepEqual(kept('off'), kept('wallpaper'));
});

void test('exactly one glass pipeline is in charge', () => {
	forEveryCase((_look, env, { mode, classes, frost }, label) => {
		const full = env.performance === 'full';
		const has = (name: string): boolean => classes.includes(name);
		assert.equal(has('gp-glass'), mode !== 'off', label);
		assert.equal(has('gp-native'), mode === 'native', label);
		assert.equal(has('gp-wallpaper'), mode === 'wallpaper', label);
		assert.equal(has('gp-blur'), mode === 'wallpaper' && full, label);
		assert.equal(has('gp-frost'), mode === 'native' && full, label);
		assert.equal(frost !== null, mode === 'native' && full, label);
		if (frost) assert.deepEqual(Object.keys(frost).sort(), [...FLOATING_REGIONS].sort(), label);
	});
});

void test('regions that are switched off get no styling', () => {
	forEveryCase((look, _env, compiled, label) => {
		if (compiled.mode === 'off') return;
		for (const id of REGION_IDS) {
			const { enabled } = look.regions[id];
			assert.equal(compiled.classes.includes(`gp-r-${kebab(id)}`), enabled, `${label}, ${id}`);
			assert.equal(`--gp-${kebab(id)}-opacity` in compiled.vars, enabled, `${label}, ${id}`);
		}
	});
});

void test('readability only ever raises opacity, and stricter levels raise it further', () => {
	forEveryCase((look, env, compiled, label) => {
		if (compiled.mode === 'off' || env.readability !== 'off') return;
		for (const id of REGION_IDS) {
			if (!look.regions[id].enabled) continue;
			let previous = look.regions[id].opacity;
			for (const readability of READABILITY_LEVELS) {
				const guarded = compileLook(look, { ...env, readability });
				const opacity = opacityOf(guarded, id);
				assert.ok(opacity >= previous && opacity <= 100, `${label}, ${id} at ${readability}: ${opacity} after ${previous}`);
				const raised = guarded.raised[id];
				if (raised !== undefined) assert.ok(raised > look.regions[id].opacity && opacity >= raised, `${label}, ${id} reports ${raised}`);
				previous = opacity;
			}
		}
	});
});

void test('floating panels are nearly solid when nothing blurs behind them', () => {
	for (const mode of ['wallpaper', 'native']) {
		const compiled = compileLook(change(withOpacity(glassLook(), 0), { 'glass.mode': mode }), environment({ performance: 'light', readability: 'off' }));
		for (const id of FLOATING_REGIONS) assert.ok(opacityOf(compiled, id) >= 90, `${id} in ${mode}`);
		assert.ok(opacityOf(compiled, 'statusBar') >= 90, `status bar in ${mode}`);
		assert.equal(opacityOf(compiled, 'editor'), 0);
	}
	const native = compileLook(change(withOpacity(glassLook(), 0), { 'glass.mode': 'native' }), environment({ readability: 'off' }));
	assert.ok(opacityOf(native, 'statusBar') >= 90, 'the system does not blur notes behind the status bar');
});

void test('floating panels stay readable over a white page and a black picture', () => {
	for (const mode of ['wallpaper', 'native']) {
		for (const dark of [false, true]) {
			const env = environment({ dark });
			const compiled = compileLook(change(withOpacity(glassLook(), 0), { 'glass.mode': mode }), env);
			for (const id of FLOATING_REGIONS) {
				const base = id === 'menus' ? env.theme.surface : env.theme.background;
				for (const behind of [BLACK, WHITE]) {
					const ratio = contrast(env.theme.text, mix(base, behind, opacityOf(compiled, id) / 100));
					assert.ok(ratio >= (id === 'menus' ? 3 : 4.5), `${id} in ${mode}: ${ratio}`);
				}
			}
		}
	}
});

void test('an image without a sample is treated as the worst case', () => {
	const look = change(withOpacity(glassLook(), 0), { 'wallpaper.kind': 'image', 'wallpaper.image': 'a.png', 'wallpaper.dim': 0 });
	const editor = (changes: Partial<CompileEnv>): number => opacityOf(compileLook(look, environment({ wallpaperUrl: 'app://local/a.png', ...changes })), 'editor');
	const white = { r: 255, g: 255, b: 255 };
	const black = { r: 0, g: 0, b: 0 };
	assert.equal(editor({}), editor({ wallpaperExtremes: [black, white] }));
	assert.ok(editor({}) > editor({ wallpaperExtremes: [white, white] }));
});

void test('a missing image falls back to the built-in wallpaper', () => {
	const look = change(glassLook(), { 'wallpaper.kind': 'image', 'wallpaper.image': 'gone.png' });
	const { classes, vars } = compileLook(look, environment({ wallpaperUrl: null }));
	assert.ok(classes.includes('gp-wall-aurora'));
	assert.equal('--gp-wall' in vars, false);
});

void test('light performance softens the wallpaper once instead of blurring live', () => {
	const blur = (performance: 'full' | 'light'): number =>
		Number.parseFloat(compileLook(glassLook(), environment({ performance })).vars['--gp-wall-blur'] ?? '');
	assert.equal(blur('full'), 0);
	assert.ok(blur('light') > 0);
});

void test('cssUrl cannot be closed from inside', () => {
	const hostile = ['a").png', 'a"b', "a'b", 'a)b(c', 'a\\', 'a\\"', 'a\nb', 'a\r\fb', '</style>', '"); } body { display: none } a("', '桌布 (1).png'];
	for (const name of hostile) {
		const css = cssUrl(`app://local/${name}`);
		assert.match(css, /^url\("[^"\\()<>\n\r\f]*"\)$/, name);
		assert.equal(decodeURIComponent(css.slice(5, -2)), `app://local/${name}`, 'the address still names the same file');
	}
});
