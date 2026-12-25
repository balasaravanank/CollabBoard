/**
 * jsPDF pulls in canvg for its `html()` renderer, which CollabBoard never uses: the board is
 * drawn straight onto a canvas and handed to jsPDF as an image. Bundling canvg costs about a
 * megabyte and drags in core-js, so the build aliases it to this stub. If anything ever calls
 * the HTML path it says so plainly instead of failing in a strange way.
 */
export class Canvg {
  static from(): never {
    throw new Error("Rendering HTML to canvas is not part of this build.");
  }
}

export default { Canvg };
