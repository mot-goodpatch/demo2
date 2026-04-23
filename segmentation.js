/**
 * Background removal via MediaPipe Selfie Segmentation
 * with stricter threshold processing for cleaner edges.
 */
class ImageSegmenter {
    constructor() {
        this.model = null;
        this.available = false;
        this.pendingResolve = null;

        try {
            if (typeof SelfieSegmentation === 'undefined') return;

            this.model = new SelfieSegmentation({
                locateFile: file =>
                    `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/${file}`
            });
            // modelSelection 0 = landscape model (wider scene coverage, better for general objects)
            this.model.setOptions({ modelSelection: 0 });
            this.model.onResults(r => this._onResults(r));
            this.available = true;
        } catch (e) {
            console.warn('Segmenter unavailable:', e);
        }
    }

    async process(imgEl) {
        if (!this.available || !this.model) return null;
        return new Promise(resolve => {
            this.pendingResolve = resolve;
            this.model.send({ image: imgEl }).catch(() => {
                if (this.pendingResolve) { this.pendingResolve = null; resolve(null); }
            });
        });
    }

    _onResults(results) {
        if (!this.pendingResolve) return;
        const resolve = this.pendingResolve;
        this.pendingResolve = null;
        resolve(this._buildCutout(results));
    }

    _buildCutout(results) {
        const W = results.image.width;
        const H = results.image.height;

        // Draw original image
        const imgC = document.createElement('canvas');
        imgC.width = W; imgC.height = H;
        const imgCtx = imgC.getContext('2d');
        imgCtx.drawImage(results.image, 0, 0);
        const imgData = imgCtx.getImageData(0, 0, W, H);

        // Draw grayscale mask
        const mskC = document.createElement('canvas');
        mskC.width = W; mskC.height = H;
        const mskCtx = mskC.getContext('2d');
        mskCtx.drawImage(results.segmentationMask, 0, 0);
        const mskData = mskCtx.getImageData(0, 0, W, H);

        // Threshold: pixels below LOW are discarded, above HIGH are kept,
        // between LOW–HIGH are feathered. Stricter than before to remove fringe.
        const LOW = 100, HIGH = 210;
        let fgSum = 0;

        for (let i = 0; i < imgData.data.length; i += 4) {
            const m = mskData.data[i]; // red channel = grayscale mask value
            let a;
            if (m >= HIGH) {
                a = 255; fgSum++;
            } else if (m < LOW) {
                a = 0;
            } else {
                a = Math.round((m - LOW) / (HIGH - LOW) * 255);
                fgSum += a / 255;
            }
            imgData.data[i + 3] = a;
        }

        imgCtx.putImageData(imgData, 0, 0);

        // If less than 12% foreground, the model didn't find a subject → fall back
        if (fgSum / (W * H) < 0.12) return null;

        return this._trim(imgC);
    }

    _trim(canvas) {
        const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let x0 = canvas.width, x1 = 0, y0 = canvas.height, y1 = 0;

        for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] > 12) {
                const x = (i / 4) % canvas.width;
                const y = Math.floor((i / 4) / canvas.width);
                if (x < x0) x0 = x; if (x > x1) x1 = x;
                if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
        }

        if (x0 >= x1 || y0 >= y1 || (x1 - x0) < 12 || (y1 - y0) < 12) return null;

        const out = document.createElement('canvas');
        out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
        out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
        return out;
    }
}

window.ImageSegmenter = ImageSegmenter;
