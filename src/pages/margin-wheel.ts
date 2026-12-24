import { PAGE_CLASS } from './glass-pane';

/** What a wheel moves that counts in lines and not in pixels, for one line. */
const LINE_PX = 40;
/** `WheelEvent.deltaMode` for lines and for pages. The names are not there where the tests run. */
const [IN_LINES, IN_PAGES] = [1, 2];
/** Of a page a little stays in view, as it does when the browser scrolls by pages. */
const PAGE_SHARE = 0.875;

/** Whether there is room left to go `by`, between the two ends of a scroller. */
function hasRoom(by: number, at: number, from: number, to: number): boolean {
	return by > 0 ? at < to - 1 : by < 0 && at > from + 1;
}

/** Whether an element scrolls, and has not reached its end in the direction asked for. */
function gives(part: Element, left: number, top: number): boolean {
	const { overflowX, overflowY, direction } = getComputedStyle(part);
	const scrolls = (overflow: string): boolean => overflow === 'auto' || overflow === 'scroll';
	const [wide, high] = [part.scrollWidth - part.clientWidth, part.scrollHeight - part.clientHeight];
	// From right to left a scroller counts from zero downwards.
	const [first, last] = direction === 'rtl' ? [-wide, 0] : [0, wide];
	return (scrolls(overflowY) && hasRoom(top, part.scrollTop, 0, high)) || (scrolls(overflowX) && hasRoom(left, part.scrollLeft, first, last));
}

/** A turn of the wheel in pixels, for the element that it is to scroll. */
function stepOf({ deltaMode, deltaX, deltaY }: WheelEvent, part: Element): [across: number, down: number] {
	if (deltaMode === IN_LINES) return [deltaX * LINE_PX, deltaY * LINE_PX];
	if (deltaMode === IN_PAGES) return [deltaX * part.clientWidth * PAGE_SHARE, deltaY * part.clientHeight * PAGE_SHARE];
	return [deltaX, deltaY];
}

/**
 * A page on glass has a margin around it, where the wallpaper shows. Without the plugin a note fills its tab, so the wheel
 * scrolls it wherever the pointer is, also at the very edge of the window, where a hand ends up by itself. The margin
 * belongs to the tab, which scrolls nothing. So a turn of the wheel there goes to what lies beside it on the page.
 *
 * It arrives at once and not in the soft steps of the app, which only the browser can give to its own scrolling.
 */
export function turnOnMargin(event: WheelEvent): void {
	const pane = event.target as HTMLElement | null;
	// With Ctrl the wheel zooms.
	if (event.ctrlKey || event.defaultPrevented || !pane?.matches(`.workspace-leaf-content.${PAGE_CLASS}`)) return;
	// Stacked tabs slide sideways under the wheel. What the browser scrolls by itself is not scrolled a second time.
	for (let around = pane.parentElement; around; around = around.parentElement) if (gives(around, event.deltaX, event.deltaY)) return;
	const { left, top, right, bottom } = pane.getBoundingClientRect();
	const { paddingLeft, paddingTop, paddingRight, paddingBottom } = getComputedStyle(pane);
	const inside = (value: number, from: number, to: number): number => Math.min(Math.max(value, from + 1), to - 1);
	const beside = pane.ownerDocument.elementFromPoint(
		inside(event.clientX, left + parseFloat(paddingLeft), right - parseFloat(paddingRight)),
		inside(event.clientY, top + parseFloat(paddingTop), bottom - parseFloat(paddingBottom)),
	);
	// Something that floats over the page, a menu for example, is not part of it.
	for (let part = beside; part && part !== pane && pane.contains(part); part = part.parentElement) {
		if (!gives(part, event.deltaX, event.deltaY)) continue;
		const [across, down] = stepOf(event, part);
		part.scrollBy({ left: across, top: down, behavior: 'instant' });
		return;
	}
}
