import { FLOATING_REGIONS, type FloatingRegionId } from '../settings/model';
import type { FrostSpec } from '../style/compile';

/**
 * Chromium draws a backdrop-filter result over the untouched original. When the
 * window root is transparent the blurred copy is transparent too, so the sharp
 * original stays visible through it. Flooding an opaque base first avoids that:
 * the panel frosts the note behind it, on a solid colour instead of the desktop.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const HOST_CLASS = 'gp-frost-filters';

function svg(doc: Document, tag: string, attributes: Record<string, string>): SVGElement {
	const element = doc.createElementNS(SVG_NS, tag);
	for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
	return element;
}

function buildFilter(doc: Document, id: FloatingRegionId, spec: FrostSpec): SVGElement {
	const filter = svg(doc, 'filter', {
		id: `gp-frost-${id}`,
		x: '0',
		y: '0',
		width: '1',
		height: '1',
		'color-interpolation-filters': 'sRGB',
	});
	const merge = svg(doc, 'feMerge', { result: 'solid' });
	merge.append(svg(doc, 'feMergeNode', { in: 'base' }), svg(doc, 'feMergeNode', { in: 'SourceGraphic' }));
	filter.append(
		svg(doc, 'feFlood', { 'flood-color': spec.color, result: 'base' }),
		merge,
		svg(doc, 'feGaussianBlur', { in: 'solid', stdDeviation: String(spec.blur), edgeMode: 'duplicate' }),
	);
	return filter;
}

export function removeFrostFilters(doc: Document): void {
	for (const host of Array.from(doc.querySelectorAll(`svg.${HOST_CLASS}`))) host.remove();
}

export function applyFrostFilters(doc: Document, specs: Record<FloatingRegionId, FrostSpec> | null): void {
	const key = JSON.stringify(specs);
	if (specs && doc.querySelector(`svg.${HOST_CLASS}`)?.getAttribute('data-key') === key) return;
	removeFrostFilters(doc);
	if (!specs) return;
	const host = svg(doc, 'svg', { class: HOST_CLASS, 'data-key': key, width: '0', height: '0', 'aria-hidden': 'true', focusable: 'false' });
	host.append(...FLOATING_REGIONS.map((id) => buildFilter(doc, id, specs[id])));
	doc.body.append(host);
}
