/**
 * Call sounds, made on the spot (no audio files): ringing for an incoming call, the
 * "it's ringing on their side" tone, busy, and a short beep when a call ends. Phones vibrate
 * along with the ringing.
 */
let ctx: AudioContext | null = null;
let timer = 0;
let gain: GainNode | null = null;

function audio(): AudioContext | null {
    try {
        ctx ??= new AudioContext();
        void ctx.resume();

        return ctx;
    } catch {
        return null;
    }
}

function beep(freqs: number[], seconds: number, at = 0, volume = 0.12) {
    const a = audio();

    if (!a) {
        return;
    }

    const start = a.currentTime + at;
    gain ??= a.createGain();
    gain.connect(a.destination);
    const g = a.createGain();
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(volume, start + 0.02);
    g.gain.setValueAtTime(volume, start + seconds - 0.05);
    g.gain.linearRampToValueAtTime(0, start + seconds);
    g.connect(gain);

    for (const f of freqs) {
        const o = a.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.connect(g);
        o.start(start);
        o.stop(start + seconds + 0.02);
    }
}

function loop(play: () => void, every: number) {
    stop();
    play();
    timer = window.setInterval(play, every);
}

export function stop() {
    window.clearInterval(timer);
    timer = 0;

    try {
        navigator.vibrate?.(0);
    } catch {
        // no vibration here
    }
}

export const tones = {
    /** Incoming call: a bright two-note ring, with vibration. */
    ring() {
        loop(() => {
            [0, 0.18, 0.36, 0.54].forEach((t, i) =>
                beep([i % 2 ? 988 : 784], 0.16, t, 0.16),
            );
            [1.1, 1.28, 1.46, 1.64].forEach((t, i) =>
                beep([i % 2 ? 988 : 784], 0.16, t, 0.16),
            );

            try {
                navigator.vibrate?.([700, 400, 700]);
            } catch {
                // no vibration here
            }
        }, 3000);
    },
    /** Calling out: their phone is ringing. */
    ringback() {
        loop(() => beep([440, 480], 1.6, 0, 0.07), 4000);
    },
    busy() {
        stop();
        [0, 1, 2].forEach((i) => beep([480, 620], 0.4, i * 0.8, 0.08));
    },
    end() {
        stop();
        beep([620], 0.12, 0, 0.08);
        beep([480], 0.18, 0.16, 0.08);
    },
    stop,
};
