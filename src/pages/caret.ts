import { RectangleMarker, layer, type EditorView } from '@codemirror/view';

/** The name that styles.css knows. */
export const CARET_CLASS = 'gp-page-caret';
/** What can stand before the text of a line: indents and quotes, then the mark of a list item, then the box of a task. */
const NOTHING_YET = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?)?$/;

/** True where the text of a line would begin and there is none yet, so that no letter stands beside the caret. */
export function standsAlone(line: string, at: number): boolean {
	return NOTHING_YET.test(line.slice(0, at)) && line.charAt(at).trim() === '';
}

/**
 * The caret has no shadow of its own. Beside letters it has theirs, but where a
 * line begins there are none yet, and on a wallpaper of nearly its colour it
 * cannot be seen. This puts a small box behind it there. styles.css gives the box
 * a size and a colour on pages whose text has a shadow, and nowhere else.
 */
export class CaretPlate {
	private readonly spec: Parameters<typeof layer>[0] = {
		above: false,
		markers: (view) => (caretStandsAlone(view) ? RectangleMarker.forRange(view, CARET_CLASS, view.state.selection.main) : []),
		update: ({ docChanged, selectionSet, geometryChanged }) => docChanged || selectionSet || geometryChanged,
	};
	readonly extension = layer(this.spec);

	/**
	 * An editor keeps hold of the extensions it was opened with, also after they were
	 * taken out again, and one function of the plugin is enough to keep all of its
	 * code. These two belong to the language itself and draw nothing.
	 */
	release(): void {
		this.spec.markers = [].slice.bind([], 0, 0);
		this.spec.update = Boolean.bind(null, false);
	}
}

function caretStandsAlone({ state }: EditorView): boolean {
	const { main } = state.selection;
	const { from, text } = state.doc.lineAt(main.head);
	return main.empty && standsAlone(text, main.head - from);
}
