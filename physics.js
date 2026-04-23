/**
 * Physics world — right-panel canvas, ground at 78% height.
 */
class PhysicsWorld {
    constructor(containerId) {
        const { Engine, Render, Runner } = Matter;

        this.container = document.getElementById(containerId);
        // Panel is 64vw with --mg (40px) padding on all sides
        const MG = 40;
        this.W = Math.floor(window.innerWidth * 0.64 - MG * 2);
        this.H = Math.floor(window.innerHeight - MG * 2);
        this.GROUND_Y = this.H;

        this.engine = Engine.create();
        this.world = this.engine.world;

        this.render = Render.create({
            element: this.container,
            engine: this.engine,
            options: {
                width: this.W,
                height: this.H,
                wireframes: false,
                background: '#ffffff'
            }
        });

        Render.run(this.render);
        this.runner = Runner.create();
        Runner.run(this.runner, this.engine);

        this.objects = [];
        this._createBoundaries();
        this._setupInteraction();
        this._setupSettling();

        window.addEventListener('resize', () => this._onResize());
    }

    _createBoundaries() {
        const { Bodies, Composite } = Matter;
        const { W, GROUND_Y: G } = this;
        const T = 60;
        const opts = { isStatic: true, label: 'boundary', render: { visible: false } };

        if (this._bounds) Composite.remove(this.world, this._bounds);
        this._bounds = [
            Bodies.rectangle(W / 2, G + T / 2, W + T * 2, T, opts),  // floor
            Bodies.rectangle(-T / 2, G / 2, T, G + T * 2, opts),      // left wall
            Bodies.rectangle(W + T / 2, G / 2, T, G + T * 2, opts)    // right wall
        ];
        Composite.add(this.world, this._bounds);
    }

    _setupInteraction() {
        const { Query, Composite } = Matter;

        const hitTest = (clientX, clientY) => {
            const rect = this.render.canvas.getBoundingClientRect();
            const pos = {
                x: (clientX - rect.left) / rect.width * this.W,
                y: (clientY - rect.top) / rect.height * this.H
            };
            return Query.point(Composite.allBodies(this.world), pos)
                .find(b => b.label !== 'boundary');
        };

        // Mouse
        let downAt = null;
        this.render.canvas.addEventListener('mousedown', e => {
            downAt = { x: e.clientX, y: e.clientY, t: Date.now() };
        });
        this.render.canvas.addEventListener('mouseup', e => {
            if (!downAt) return;
            const dx = e.clientX - downAt.x, dy = e.clientY - downAt.y;
            if (Math.sqrt(dx * dx + dy * dy) < 8 && Date.now() - downAt.t < 280) {
                const hit = hitTest(e.clientX, e.clientY);
                if (hit?.originalData) window.app.showModal(hit.originalData, hit);
            }
            downAt = null;
        });

        // Touch
        let touchAt = null;
        this.render.canvas.addEventListener('touchstart', e => {
            touchAt = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
        }, { passive: true });
        this.render.canvas.addEventListener('touchend', e => {
            if (!touchAt) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - touchAt.x, dy = t.clientY - touchAt.y;
            if (Math.sqrt(dx * dx + dy * dy) < 15 && Date.now() - touchAt.t < 350) {
                const hit = hitTest(t.clientX, t.clientY);
                if (hit?.originalData) window.app.showModal(hit.originalData, hit);
            }
            touchAt = null;
        });
    }

    _setupSettling() {
        const { Events, Body, Composite } = Matter;
        Events.on(this.engine, 'afterUpdate', () => {
            Composite.allBodies(this.world).forEach(body => {
                if (body.isStatic || body.label === 'boundary') return;
                if (body.speed < 0.1 && body.angularSpeed < 0.008) {
                    body._settle = (body._settle || 0) + 1;
                } else {
                    body._settle = 0;
                }
                if (body._settle > 70) {
                    Body.setStatic(body, true);
                    body._settle = 0;
                }
            });
        });
    }

    addCutout(cutoutCanvas, originalData, options = {}) {
        const { Bodies, Body, Composite } = Matter;

        const srcMax = Math.max(cutoutCanvas.width, cutoutCanvas.height);
        const maxDim = Math.min(this.W, this.GROUND_Y) * 0.26;
        const minDim = 40;

        let scale;
        if (options.scale !== undefined) {
            scale = options.scale;
        } else {
            scale = Math.max(minDim / srcMax, Math.min(maxDim / srcMax, 1));
            scale *= 0.7 + Math.random() * 0.55; // size variety
        }

        const w = Math.round(cutoutCanvas.width * scale);
        const h = Math.round(cutoutCanvas.height * scale);
        const pad = 24;

        const x = options.x !== undefined
            ? options.x
            : pad + w / 2 + Math.random() * Math.max(0, this.W - w - pad * 2);
        const y = options.y !== undefined ? options.y : -(h / 2 + 30);
        const isStatic = options.isStatic || false;
        const angle = options.angle !== undefined
            ? options.angle
            : (isStatic ? 0 : (Math.random() - 0.5) * 0.16);

        const body = Bodies.rectangle(x, y, w, h, {
            restitution: 0.18,
            friction: 0.65,
            frictionAir: 0.007,
            isStatic,
            angle,
            render: {
                sprite: {
                    texture: cutoutCanvas.toDataURL('image/png'),
                    xScale: scale,
                    yScale: scale
                }
            }
        });

        if (!isStatic) {
            Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.04);
        }

        body.originalData = originalData;
        body.cutoutData = cutoutCanvas.toDataURL('image/png');
        body.savedScale = scale;

        Composite.add(this.world, body);
        this.objects.push(body);
        return body;
    }

    _onResize() {
        const MG = 40;
        this.W = Math.floor(window.innerWidth * 0.64 - MG * 2);
        this.H = Math.floor(window.innerHeight - MG * 2);
        this.GROUND_Y = this.H;
        this.render.canvas.width = this.W;
        this.render.canvas.height = this.H;
        this.render.options.width = this.W;
        this.render.options.height = this.H;
        this._createBoundaries();
    }

    removeObject(body) {
        const { Composite, Body } = Matter;
        Composite.remove(this.world, body);
        this.objects = this.objects.filter(b => b !== body);

        // Re-wake all settled bodies so floating objects fall again
        Composite.allBodies(this.world).forEach(b => {
            if (b.label === 'boundary') return;
            if (b.isStatic) {
                Body.setStatic(b, false);
                b._settle = 0;
            }
        });
    }

    getStoredState() {
        return this.objects.map(b => ({
            x: b.position.x,
            y: b.position.y,
            angle: b.angle,
            scale: b.savedScale,
            cutoutData: b.cutoutData,
            originalData: b.originalData
        }));
    }

    restoreFromState(state) {
        state.forEach(item => {
            const img = new Image();
            img.onload = () => {
                const c = document.createElement('canvas');
                c.width = img.width; c.height = img.height;
                c.getContext('2d').drawImage(img, 0, 0);
                this.addCutout(c, item.originalData, {
                    x: item.x, y: item.y, angle: item.angle,
                    scale: item.scale, isStatic: true
                });
            };
            img.src = item.cutoutData;
        });
    }

    clearAll() {
        const { Composite } = Matter;
        this.objects.forEach(b => Composite.remove(this.world, b));
        this.objects = [];
    }
}

window.PhysicsWorld = PhysicsWorld;
