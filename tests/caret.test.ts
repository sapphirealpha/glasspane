import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditorView } from '@codemirror/view';
import { CaretPlate, CursorRoom, FADE, standsAlone } from '../src/pages/caret';
import { RULES } from './support/stylesheet';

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

void test('an editor on glass keeps the cursor out of the part of the note that fades', () => {
	const room = new CursorRoom();
	const [onGlass, plain] = [{}, {}] as [EditorView, EditorView];
	const ask = room.roomOf;
	assert.equal(ask(onGlass), undefined, 'nothing is said of an editor that nobody has told of');
	room.set(onGlass, true);
	room.set(plain, false);
	assert.deepEqual([ask(onGlass), ask(plain)], [FADE, undefined]);
	room.set(onGlass, false);
	assert.equal(ask(onGlass), undefined, 'and no longer when the glass is gone');
	// What the editor keeps hold of after the plugin is gone is none of the plugin's own code.
	assert.match(Function.prototype.toString.call(ask), /\[native code\]/);
	// And that is what the editor is handed, for the room that it leaves when it scrolls to the cursor.
	const handed = room.extension as unknown as { facet: unknown; value: unknown };
	assert.deepEqual([handed.facet === EditorView.scrollMargins, handed.value === ask], [true, true]);
});

void test('the room for the cursor is as wide as the fading edges in the stylesheet', () => {
	const fades = RULES.filter(({ selectors, declarations }) => selectors.some((selector) => selector.includes('.cm-scroller')) && /mask-image/.test(declarations));
	assert.equal(fades.length, 1);
	const stops = /mask-image:\s*linear-gradient\(to bottom, transparent, #000 (\d+)px, #000 calc\(100% - (\d+)px\)/.exec(fades[0]?.declarations ?? '');
	assert.deepEqual(stops?.slice(1).map(Number), [FADE.top, FADE.bottom]);
});
