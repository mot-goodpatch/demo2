class App {
    constructor() {
        this.physics = new PhysicsWorld('canvas-container');
        this.storage = new AppStorage();
        this.segmenter = null;
        this._queue = [];
        this._processing = false;

        this._initSegmenter();
        this._initUI();
        this._loadState();

        setInterval(() => this._save(), 6000);
        window.addEventListener('beforeunload', () => this._save());
    }

    _initSegmenter() {
        try { this.segmenter = new ImageSegmenter(); }
        catch (e) { console.warn('Segmenter init error:', e); }
    }

    _initUI() {
        const dropZone = document.getElementById('drop-zone');
        const fileInput = document.getElementById('file-input');

        this.modalEl = document.getElementById('modal');
        this.modalImg = document.getElementById('modal-img');
        this._activeBody = null;

        // Date label: "2026  April 1 – 30"
        const now = new Date();
        const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const monthName = now.toLocaleString('en-US', { month: 'long' });
        document.getElementById('date-label').textContent =
            `${now.getFullYear()}  ${monthName} 1 – ${daysInMonth}`;

        // Drop zone: click → file picker
        dropZone.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', e => {
            this._enqueue(Array.from(e.target.files));
            fileInput.value = '';
        });

        // Drag & drop (count depth to handle child-element enter/leave)
        let depth = 0;
        document.addEventListener('dragenter', e => {
            e.preventDefault();
            if (++depth === 1) dropZone.classList.add('drag-active');
        });
        document.addEventListener('dragleave', () => {
            if (--depth <= 0) { depth = 0; dropZone.classList.remove('drag-active'); }
        });
        document.addEventListener('dragover', e => e.preventDefault());
        document.addEventListener('drop', e => {
            e.preventDefault();
            depth = 0;
            dropZone.classList.remove('drag-active');
            const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
            this._enqueue(files);
        });

        // Share
        document.getElementById('share-btn').addEventListener('click', () => this._share());

        // Modal: close
        document.getElementById('modal-bg').addEventListener('click', () => this.hideModal());
        document.getElementById('modal-close').addEventListener('click', () => this.hideModal());
        document.addEventListener('keydown', e => { if (e.key === 'Escape') this.hideModal(); });

        // Modal: delete selected object
        document.getElementById('modal-delete').addEventListener('click', () => {
            if (this._activeBody) {
                this.physics.removeObject(this._activeBody);
                this._activeBody = null;
                this._save();
            }
            this.hideModal();
        });
    }

    _enqueue(files) {
        this._queue.push(...files);
        this._processQueue();
    }

    async _processQueue() {
        if (this._processing || !this._queue.length) return;
        this._processing = true;
        while (this._queue.length) {
            await this._processFile(this._queue.shift());
        }
        this._processing = false;
        this._save();
    }

    async _processFile(file) {
        this._showStatus(`処理中 — ${file.name.slice(0, 24)}`);
        try {
            const raw = await this._readFile(file);
            const compressed = await this.storage.compressImage(raw, 1200, 1200, 0.85);
            const img = await this._loadImg(compressed);

            let cutout = null;
            if (this.segmenter?.available) {
                cutout = await this.segmenter.process(img);
            }

            // Fallback: photo-card style (white border + subtle shadow baked into canvas)
            if (!cutout) cutout = this._makeCard(img);

            this.physics.addCutout(cutout, compressed);
        } catch (err) {
            console.error('Process error:', err);
        }
        this._hideStatus();
    }

    // Creates a photo-card canvas: white padding + drop shadow painted on canvas.
    // Renders like the stacked-card look in the reference images.
    _makeCard(img) {
        const MAX = 300;
        const s = Math.min(1, MAX / Math.max(img.width, img.height));
        const iw = Math.round(img.width * s);
        const ih = Math.round(img.height * s);
        const pad = 7;
        const shadow = 10;

        const c = document.createElement('canvas');
        c.width = iw + pad * 2 + shadow;
        c.height = ih + pad * 2 + shadow;
        const ctx = c.getContext('2d');

        // Transparent base (so only the card + shadow is visible)
        ctx.clearRect(0, 0, c.width, c.height);

        // Shadow beneath the card
        ctx.shadowColor = 'rgba(0,0,0,0.18)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetX = 2;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = '#fff';
        ctx.fillRect(pad, pad, iw + pad, ih + pad);
        ctx.shadowColor = 'transparent';

        // Image inside white border
        ctx.drawImage(img, 0, 0, img.width, img.height, pad + pad / 2, pad + pad / 2, iw, ih);
        return c;
    }

    async _share() {
        if (!this.physics.objects.length) {
            this._showStatus('先に画像を追加してください');
            setTimeout(() => this._hideStatus(), 2000);
            return;
        }

        const physicsCanvas = this.physics.render.canvas;

        // Composite physics canvas + date/name overlay
        const out = document.createElement('canvas');
        out.width = physicsCanvas.width;
        out.height = physicsCanvas.height;
        const ctx = out.getContext('2d');
        ctx.drawImage(physicsCanvas, 0, 0);

        const dateText = document.getElementById('date-label').textContent;
        const nameText = document.getElementById('name-input').value.trim();
        ctx.font = '15px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillText(dateText, 20, 32);
        if (nameText) {
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fillText(nameText, 20, 56);
        }

        let blob;
        try {
            blob = await new Promise((res, rej) => out.toBlob(b => b ? res(b) : rej(), 'image/png'));
        } catch {
            this._showStatus('キャプチャに失敗しました');
            setTimeout(() => this._hideStatus(), 2000);
            return;
        }

        const filename = `stack-${Date.now()}.png`;
        const file = new File([blob], filename, { type: 'image/png' });

        // Web Share API (mobile / Safari / Chrome on Android)
        if (navigator.share && navigator.canShare?.({ files: [file] })) {
            try {
                await navigator.share({ files: [file], title: 'Cut & Stack' });
                return;
            } catch (e) {
                if (e.name === 'AbortError') return; // user cancelled
            }
        }

        // Fallback: download
        const url = URL.createObjectURL(blob);
        const a = Object.assign(document.createElement('a'), { href: url, download: filename });
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    showModal(src, body = null) {
        this._activeBody = body;
        this.modalImg.src = src;
        this.modalEl.classList.add('show');
    }

    hideModal() {
        this.modalEl.classList.remove('show');
        setTimeout(() => {
            if (!this.modalEl.classList.contains('show')) this.modalImg.src = '';
        }, 300);
    }

    _save() { this.storage.save(this.physics.getStoredState()); }

    async _loadState() {
        const state = await this.storage.load();
        if (state?.length) this.physics.restoreFromState(state);
    }

    _readFile(file) {
        return new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = e => res(e.target.result);
            r.onerror = rej;
            r.readAsDataURL(file);
        });
    }

    _loadImg(src) {
        return new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = rej;
            img.src = src;
        });
    }

    _showStatus(msg) {
        const el = document.getElementById('status');
        el.textContent = msg;
        el.classList.remove('hidden');
    }

    _hideStatus() {
        document.getElementById('status').classList.add('hidden');
    }
}

window.addEventListener('DOMContentLoaded', () => { window.app = new App(); });
