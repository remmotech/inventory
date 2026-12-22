/** Recording a voice note: the microphone, how loud it is (for the bars), and the result. */
export type Recording = {
    blob: Blob;
    mime: string;
    seconds: number;
    peaks: number[];
};

export type Recorder = {
    /** Loudness right now, 0–1 (for the live meter). */
    level: () => number;
    elapsed: () => number;
    stop: () => Promise<Recording>;
    cancel: () => void;
};

export const MAX_VOICE_SECONDS = 5 * 60;

function pickType(): string {
    for (const t of [
        'audio/webm;codecs=opus',
        'audio/ogg;codecs=opus',
        'audio/mp4',
        'audio/webm',
    ]) {
        if (
            typeof MediaRecorder !== 'undefined' &&
            MediaRecorder.isTypeSupported(t)
        ) {
            return t;
        }
    }

    return '';
}

/** 48 bars from the loudness samples. */
function bars(samples: number[], count = 48): number[] {
    if (!samples.length) {
        return Array.from({ length: count }, () => 0.1);
    }

    const out: number[] = [];
    const per = samples.length / count;

    for (let i = 0; i < count; i++) {
        const slice = samples.slice(
            Math.floor(i * per),
            Math.max(Math.floor((i + 1) * per), Math.floor(i * per) + 1),
        );
        out.push(Math.max(...slice));
    }

    const top = Math.max(...out, 0.05);

    return out.map((v) => Math.round(Math.max(0.08, v / top) * 100) / 100);
}

export async function startRecording(): Promise<Recorder> {
    if (
        typeof MediaRecorder === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia
    ) {
        throw new Error('Voice notes don’t work in this browser.');
    }

    let stream: MediaStream;

    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
            },
        });
    } catch (e) {
        throw new Error(
            e instanceof DOMException && e.name === 'NotAllowedError'
                ? 'Allow the microphone to record voice notes.'
                : 'The microphone isn’t available.',
        );
    }

    const type = pickType();
    const rec = new MediaRecorder(stream, {
        ...(type ? { mimeType: type } : {}),
        audioBitsPerSecond: 32_000,
    });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const samples: number[] = [];
    let now = 0;

    const read = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;

        for (const v of buf) {
            const x = (v - 128) / 128;
            sum += x * x;
        }

        now = Math.min(1, Math.sqrt(sum / buf.length) * 3);
    };
    const sampler = window.setInterval(() => {
        read();
        samples.push(now);
    }, 100);

    const started = Date.now();
    rec.start(250);

    const release = () => {
        window.clearInterval(sampler);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => undefined);
    };

    return {
        level: () => now,
        elapsed: () => (Date.now() - started) / 1000,
        cancel: () => {
            rec.onstop = null;

            if (rec.state !== 'inactive') {
                rec.stop();
            }

            release();
        },
        stop: () =>
            new Promise<Recording>((resolve, reject) => {
                const seconds = Math.min(
                    MAX_VOICE_SECONDS,
                    Math.round((Date.now() - started) / 100) / 10,
                );
                rec.onstop = () => {
                    release();
                    const mime = (rec.mimeType || type || 'audio/webm').split(
                        ';',
                    )[0];
                    const blob = new Blob(chunks, { type: mime });

                    if (blob.size === 0 || seconds < 0.5) {
                        reject(new Error('Too short.'));

                        return;
                    }

                    resolve({ blob, mime, seconds, peaks: bars(samples) });
                };

                if (rec.state !== 'inactive') {
                    rec.stop();
                } else {
                    rec.onstop(new Event('stop'));
                }
            }),
    };
}
