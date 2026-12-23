/**
 * Celebration effects: a full-screen canvas of spinning gold coins and confetti, little
 * synthesized sounds (no audio files), and a buzz on phones. All of it is skipped quietly
 * where the browser doesn't allow it.
 */

type Particle = {
    kind: 'coin' | 'confetti';
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    spin: number;
    spinSpeed: number;
    rot: number;
    rotSpeed: number;
    color: string;
    life: number;
    maxLife: number;
};

export const LEVEL_COLORS: Record<string, string[]> = {
    coins: ['#D4537E', '#ED93B1', '#FBEAF0', '#F07569', '#fbbf24'],
    silver: ['#e2e8f0', '#94a3b8', '#cbd5e1', '#ffffff', '#64748b'],
    gold: ['#fde047', '#f59e0b', '#fbbf24', '#fff7ae', '#d97706'],
    diamond: ['#7dd3fc', '#38bdf8', '#e0f2fe', '#a78bfa', '#ffffff'],
    party: ['#F07569', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6'],
};

/** Full-screen particle layer, created on first use and removed when idle. */
class Burst {
    private canvas: HTMLCanvasElement | null = null;
    private ctx: CanvasRenderingContext2D | null = null;
    private parts: Particle[] = [];
    private frame = 0;
    private last = 0;

    private ensure() {
        if (this.canvas) {
            return;
        }

        const c = document.createElement('canvas');
        c.setAttribute('aria-hidden', 'true');
        c.style.cssText =
            'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483000';
        document.body.appendChild(c);
        this.canvas = c;
        this.ctx = c.getContext('2d');
        this.resize();
        window.addEventListener('resize', this.resize);
    }

    private resize = () => {
        if (!this.canvas) {
            return;
        }

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        this.canvas.width = window.innerWidth * dpr;
        this.canvas.height = window.innerHeight * dpr;
        this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    /** Coins and/or confetti exploding out of (x, y). */
    emit(
        x: number,
        y: number,
        opts: {
            coins?: number;
            confetti?: number;
            colors?: string[];
            power?: number;
        },
    ) {
        this.ensure();
        const colors = opts.colors ?? LEVEL_COLORS.party;
        const power = opts.power ?? 1;
        const add = (kind: Particle['kind'], n: number) => {
            for (let i = 0; i < n; i++) {
                const a = Math.random() * Math.PI * 2;
                const speed =
                    (kind === 'coin' ? 5 : 7) * power * (0.45 + Math.random());
                this.parts.push({
                    kind,
                    x,
                    y,
                    vx: Math.cos(a) * speed,
                    vy: Math.sin(a) * speed - (kind === 'coin' ? 6 : 5) * power,
                    size:
                        kind === 'coin'
                            ? 9 + Math.random() * 7
                            : 5 + Math.random() * 6,
                    spin: Math.random() * Math.PI,
                    spinSpeed: 0.12 + Math.random() * 0.2,
                    rot: Math.random() * Math.PI,
                    rotSpeed: (Math.random() - 0.5) * 0.3,
                    color: colors[i % colors.length],
                    life: 0,
                    maxLife: 90 + Math.random() * 60,
                });
            }
        };

        add('coin', opts.coins ?? 0);
        add('confetti', opts.confetti ?? 0);

        if (!this.frame) {
            this.last = performance.now();
            this.frame = requestAnimationFrame(this.tick);
        }
    }

    /** Confetti raining from the top edge. */
    rain(colors: string[], n = 120) {
        this.ensure();

        for (let i = 0; i < n; i++) {
            this.parts.push({
                kind: 'confetti',
                x: Math.random() * window.innerWidth,
                y: -20 - Math.random() * window.innerHeight * 0.5,
                vx: (Math.random() - 0.5) * 2,
                vy: 2 + Math.random() * 3,
                size: 5 + Math.random() * 6,
                spin: Math.random() * Math.PI,
                spinSpeed: 0.1 + Math.random() * 0.2,
                rot: Math.random() * Math.PI,
                rotSpeed: (Math.random() - 0.5) * 0.2,
                color: colors[i % colors.length],
                life: 0,
                maxLife: 160 + Math.random() * 80,
            });
        }

        if (!this.frame) {
            this.last = performance.now();
            this.frame = requestAnimationFrame(this.tick);
        }
    }

    private tick = (now: number) => {
        const ctx = this.ctx;

        if (!ctx || !this.canvas) {
            return;
        }

        // Frame-rate independent (60 fps = 1 step).
        const step = Math.min(3, (now - this.last) / 16.67);
        this.last = now;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

        this.parts = this.parts.filter(
            (p) => p.life < p.maxLife && p.y < window.innerHeight + 40,
        );

        for (const p of this.parts) {
            p.life += step;
            p.vy += (p.kind === 'coin' ? 0.32 : 0.12) * step;
            p.vx *= Math.pow(p.kind === 'coin' ? 0.99 : 0.97, step);
            p.vy *= Math.pow(p.kind === 'coin' ? 0.995 : 0.98, step);
            p.x += p.vx * step;
            p.y += p.vy * step;
            p.spin += p.spinSpeed * step;
            p.rot += p.rotSpeed * step;

            const fade = Math.min(1, (p.maxLife - p.life) / 25);
            ctx.globalAlpha = Math.max(0, fade);
            ctx.save();
            ctx.translate(p.x, p.y);

            if (p.kind === 'coin') {
                // A coin turning: squash it sideways, lighter face / darker edge.
                const w = Math.max(0.12, Math.abs(Math.cos(p.spin)));
                ctx.scale(w, 1);
                const g = ctx.createRadialGradient(
                    -p.size * 0.3,
                    -p.size * 0.3,
                    1,
                    0,
                    0,
                    p.size,
                );
                g.addColorStop(0, '#FBEAF0');
                g.addColorStop(0.45, '#E06A93');
                g.addColorStop(1, '#993556');
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(0, 0, p.size, 0, Math.PI * 2);
                ctx.fill();
                // The heart on the coin.
                const s = p.size * 0.5;
                ctx.fillStyle = 'rgba(251, 234, 240, 0.95)';
                ctx.beginPath();
                ctx.moveTo(0, s * 0.85);
                ctx.bezierCurveTo(-s * 1.3, 0, -s * 0.9, -s, 0, -s * 0.35);
                ctx.bezierCurveTo(s * 0.9, -s, s * 1.3, 0, 0, s * 0.85);
                ctx.fill();
            } else {
                ctx.rotate(p.rot);
                ctx.scale(1, Math.abs(Math.cos(p.spin)));
                ctx.fillStyle = p.color;
                ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
            }

            ctx.restore();
        }

        ctx.globalAlpha = 1;

        if (this.parts.length) {
            this.frame = requestAnimationFrame(this.tick);
        } else {
            this.frame = 0;
            window.removeEventListener('resize', this.resize);
            this.canvas.remove();
            this.canvas = null;
            this.ctx = null;
        }
    };
}

export const burst = new Burst();

/* ---------- Sound ---------- */

const MUTE_KEY = 'points:muted';
let audio: AudioContext | null = null;

export function isMuted() {
    try {
        return localStorage.getItem(MUTE_KEY) === '1';
    } catch {
        return false;
    }
}

export function setMuted(muted: boolean) {
    try {
        localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
        // fine
    }
}

function ctx(): AudioContext | null {
    if (isMuted()) {
        return null;
    }

    try {
        audio ??= new AudioContext();
        void audio.resume();

        return audio;
    } catch {
        return null;
    }
}

function note(
    freq: number,
    at: number,
    dur: number,
    type: OscillatorType,
    vol = 0.08,
) {
    const a = ctx();

    if (!a) {
        return;
    }

    const o = a.createOscillator();
    const g = a.createGain();
    const t = a.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
}

export const sound = {
    /** The classic two-note coin. */
    coin(at = 0) {
        note(988, at, 0.08, 'square', 0.05);
        note(1319, at + 0.07, 0.28, 'square', 0.05);
    },
    /** A tiny blip for each step of the count-up. */
    tick(pitch = 0) {
        note(1400 + pitch * 18, 0, 0.04, 'triangle', 0.03);
    },
    /** Rising arpeggio for a level, badge or reward. */
    fanfare() {
        [523, 659, 784, 1047, 1319].forEach((f, i) =>
            note(f, i * 0.09, 0.35, 'triangle', 0.07),
        );
        note(1568, 0.5, 0.6, 'square', 0.035);
    },
    /** Points flying away (spent). */
    whoosh() {
        [880, 740, 622, 523].forEach((f, i) =>
            note(f, i * 0.05, 0.1, 'square', 0.035),
        );
    },
};

export function buzz(pattern: number | number[]) {
    try {
        navigator.vibrate?.(pattern);
    } catch {
        // not on this device
    }
}

export function reducedMotion() {
    return (
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    );
}
