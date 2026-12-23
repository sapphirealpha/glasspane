import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standsAlone } from '../src/pages/caret';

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
