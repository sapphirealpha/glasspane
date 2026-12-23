import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CaretPlate, standsAlone } from '../src/pages/caret';

/** The caret is the bar in the line. */
function alone(line: string): boolean {
	return standsAlone(line.replace('|', ''), line.indexOf('|'));
}

void test('the caret stands alone where the text of a line would begin and there is none yet', () => {
	for (const line of ['|', '   |', '\t|', '| ', '- |', '* |', '+ |', '  - |', '\t- |', '1. |', '12) |', '- [ ] |', '- [x] |', '> |', '>|', '> > |', '> - |', '> - [ ] |']) {
		assert.equal(alone(line), true, JSON.stringify(line));
	}
});

void test('the caret does not stand alone beside anything that can be read', () => {
	for (const line of ['a|', '|a', '字|', '|字', 'a |', 'a b |', '- a|', '- |a', '- a |', '1|', '2026-12-22|', '-|', '- [ ]|', '# |', '## |', '**|**', '`|`', '[[|]]', '> a|', '- [ ] |a']) {
		assert.equal(alone(line), false, JSON.stringify(line));
	}
});

void test('an editor that keeps the plate after the plugin is gone keeps nothing of the plugin', () => {
	const plate = new CaretPlate();
	/** What CodeMirror was given, wherever in the extension it keeps that. */
	const given = (value: unknown, known = new Set<unknown>()): { markers: () => unknown; update: () => unknown } | null => {
		if (typeof value !== 'object' || value === null || known.has(value)) return null;
		known.add(value);
		if ('markers' in value && 'update' in value) return value as { markers: () => unknown; update: () => unknown };
		return Object.values(value).reduce<ReturnType<typeof given>>((found, part) => found ?? given(part, known), null);
	};
	const spec = given(plate.extension);
	assert.ok(spec);
	assert.doesNotMatch(String(spec.markers), /native code/);
	plate.release();
	assert.equal(given(plate.extension), spec);
	for (const part of Object.values(spec)) if (typeof part === 'function') assert.match(String(part), /native code/);
	assert.deepEqual(spec.markers(), []);
	assert.equal(spec.update(), false);
});
