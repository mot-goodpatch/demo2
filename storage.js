/**
 * Data persistence using IndexedDB (no size limit vs localStorage's ~5 MB cap)
 */
class AppStorage {
    constructor() {
        this._db = null;
        this._ready = this._initDB();
    }

    _initDB() {
        return new Promise(resolve => {
            const req = indexedDB.open('cut-and-stack', 1);
            req.onupgradeneeded = e => {
                e.target.result.createObjectStore('state');
            };
            req.onsuccess = e => { this._db = e.target.result; resolve(); };
            req.onerror   = ()  => resolve(); // graceful: _db stays null
        });
    }

    async save(data) {
        await this._ready;
        if (!this._db) return;
        return new Promise(resolve => {
            const tx  = this._db.transaction('state', 'readwrite');
            tx.objectStore('state').put(data, 'items');
            tx.oncomplete = resolve;
            tx.onerror    = resolve;
        });
    }

    async load() {
        await this._ready;
        if (!this._db) return null;
        return new Promise(resolve => {
            const tx  = this._db.transaction('state', 'readonly');
            const req = tx.objectStore('state').get('items');
            req.onsuccess = () => resolve(req.result || null);
            req.onerror   = ()  => resolve(null);
        });
    }

    async compressImage(base64, maxWidth = 800, maxHeight = 800, quality = 0.7) {
        return new Promise(resolve => {
            const img = new Image();
            img.onload = () => {
                let w = img.width, h = img.height;
                if (w > maxWidth)  { h *= maxWidth  / w; w = maxWidth;  }
                if (h > maxHeight) { w *= maxHeight / h; h = maxHeight; }
                const c = document.createElement('canvas');
                c.width = w; c.height = h;
                c.getContext('2d').drawImage(img, 0, 0, w, h);
                resolve(c.toDataURL('image/jpeg', quality));
            };
            img.src = base64;
        });
    }
}

window.AppStorage = AppStorage;
