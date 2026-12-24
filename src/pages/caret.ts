import { EditorView, RectangleMarker, layer } from '@codemirror/view';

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

/** How far the text of a note fades at the upper and at the lower edge of its glass. styles.css has these numbers too. */
export const FADE = { top: 20, bottom: 32 } as const;

/**
 * A note fades out at the edges of its glass. An editor scrolls just far enough for the line with the cursor to be
 * inside its box, and that is inside the part that fades: the line that is being written would be the faintest one
 * on the page. So the editor of a note on glass is told to keep the cursor that far from its edges.
 *
 * The editor asks for this room in other places as well: a selection that is dragged starts to scroll that much
 * sooner, and a page up or down is that much shorter. A cell of a table is an editor of its own, which the app
 * scrolls by itself and to the very edge, so this does not reach it.
 */
export class CursorRoom {
	private readonly faded = new WeakMap<EditorView, typeof FADE>();
	/**
	 * The editor asks a function for the room, and keeps hold of it as it does of every extension (see `CaretPlate`).
	 * This one is the lookup of the map itself, which belongs to the language and not to the plugin.
	 */
	readonly roomOf: (editor: EditorView) => typeof FADE | undefined = WeakMap.prototype.get.bind(this.faded);
	readonly extension = EditorView.scrollMargins.of(this.roomOf as (editor: EditorView) => typeof FADE | null);

	/** Says whether the text of this editor fades at its edges. */
	set(editor: EditorView, isFaded: boolean): void {
		if (isFaded) this.faded.set(editor, FADE);
		else this.faded.delete(editor);
	}
}

function caretStandsAlone({ state }: EditorView): boolean {
	const { main } = state.selection;
	const { from, text } = state.doc.lineAt(main.head);
	return main.empty && standsAlone(text, main.head - from);
}
