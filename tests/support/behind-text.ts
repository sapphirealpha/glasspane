import type { OnVeil } from '../../src/pages/bake';
import { BLACK, WHITE, mix, type Rgb } from '../../src/style/color';

/**
 * What text has behind it where the picture shows `picture`, layer by layer: the veil, what of the relief lies on the
 * glass there, and the shadow of the text itself. `lightBehindText` gives the luminance of this in one go.
 */
export function behindText(picture: Rgb, veil: Rgb, strength: number, { lift, dim, cover, shade }: OnVeil, relief = 1): Rgb {
	return mix(shade, mix(WHITE, mix(BLACK, mix(veil, picture, strength), dim * relief), lift * relief), cover);
}
