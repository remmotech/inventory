/**
 * Voice and video calls (WebRTC). The call goes straight between the two devices, encrypted
 * end to end; when two networks can't reach each other, this server's relay passes it along
 * (still encrypted). The server only sets calls up: ringing, answered, ended, and passing the
 * connection details between the devices. The opening offer and answer are encrypted on the
 * devices too, so the server can't put itself in the middle.
 *
 * Every call has an audio and a video lane from the start, so turning the camera on (or
 * switching a voice call to video) needs no new setup: the camera is just plugged in.
 */
import { useSyncExternalStore } from 'react';
import { decrypt, encryptFor, myDevice, xsrf } from '@/lib/e2e';
import type { Cipher } from '@/lib/e2e';
import { callNative } from '@/lib/call-native';
import { tones } from '@/lib/call-tones';

export type Media = 'audio' | 'video';

export type CallInfo = {
    id: number;
    conversation_id: number;
    caller: { id: number; name: string };
    callee: { id: number; name: string };
    media: Media;
    status: 'ringing' | 'active' | 'ended' | 'missed' | 'declined' | 'busy';
    caller_device: string;
    answered_device: string | null;
    answered_at: string | null;
    ended_at: string | null;
    at: string;
    offer?: Cipher | null;
    caller_ice?: RTCIceCandidateInit[];
    answer?: Cipher | null;
};

export type Phase =
    | 'idle'
    | 'outgoing' // calling, waiting for them to answer
    | 'incoming' // ringing here
    | 'connecting' // answered, connecting the two devices
    | 'active'
    | 'reconnecting'
    | 'ended';

export type CallState = {
    phase: Phase;
    call: CallInfo | null;
    /** The other person. */
    peer: { id: number; name: string } | null;
    outgoing: boolean;
    localStream: MediaStream | null;
    remoteStream: MediaStream | null;
    camera: boolean;
    remoteCamera: boolean;
    muted: boolean;
    remoteMuted: boolean;
    speaker: boolean;
    facing: 'user' | 'environment';
    /** When the two devices connected (for the timer). */
    connectedAt: number | null;
    quality: 'good' | 'poor';
    /** Through this server's relay (the two networks couldn't reach each other). */
    relayed: boolean;
    /** "Switch to video?": asked by them (incoming) or by me (outgoing). */
    videoRequest: 'incoming' | 'outgoing' | null;
    minimized: boolean;
    pip: boolean;
    /** Why it ended (shown for a moment). */
    endedText: string | null;
    error: string | null;
};

const idle: CallState = {
    phase: 'idle',
    call: null,
    peer: null,
    outgoing: false,
    localStream: null,
    remoteStream: null,
    camera: false,
    remoteCamera: false,
    muted: false,
    remoteMuted: false,
    speaker: false,
    facing: 'user',
    connectedAt: null,
    quality: 'good',
    relayed: false,
    videoRequest: null,
    minimized: false,
    pip: false,
    endedText: null,
    error: null,
};

/** How long a call rings before it counts as missed (the server's Call::RING_SECONDS). */
const RING_MS = 20_000;

let state: CallState = idle;
const listeners = new Set<() => void>();

function set(patch: Partial<CallState>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
}

export function callState(): CallState {
    return state;
}

export function useCall(): CallState {
    return useSyncExternalStore(
        (l) => {
            listeners.add(l);

            return () => listeners.delete(l);
        },
        () => state,
        () => state,
    );
}

// ---------------------------------------------------------------- server

async function api<T>(
    url: string,
    method: 'GET' | 'POST' = 'GET',
    body?: unknown,
): Promise<T> {
    const headers: Record<string, string> = {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
    };
    const res =
        method === 'POST'
            ? await fetch(url, {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: {
                      ...headers,
                      'Content-Type': 'application/json',
                      'X-XSRF-TOKEN': xsrf(),
                  },
                  body: JSON.stringify(body ?? {}),
              })
            : await fetch(url, { credentials: 'same-origin', headers });

    if (!res.ok) {
        let message = 'The call couldn’t be set up.';

        try {
            const j = (await res.json()) as {
                message?: string;
                errors?: Record<string, string[]>;
            };
            message =
                Object.values(j.errors ?? {})[0]?.[0] ?? j.message ?? message;
        } catch {
            // keep the general message
        }

        throw new Error(message);
    }

    return (await res.json()) as T;
}

let iceCache: { at: number; servers: RTCIceServer[] } | null = null;

async function iceServers(): Promise<RTCIceServer[]> {
    if (iceCache && Date.now() - iceCache.at < 60 * 60_000) {
        return iceCache.servers;
    }

    const r = await api<{ ice_servers: RTCIceServer[] }>('/calls/ice');
    iceCache = { at: Date.now(), servers: r.ice_servers };

    return r.ice_servers;
}

// ---------------------------------------------------------------- the connection

let me: { id: number; name: string } | null = null;
let deviceId = '';
let pc: RTCPeerConnection | null = null;
let pendingIce: RTCIceCandidateInit[] = []; // theirs, before we can use them
let outgoingIce: RTCIceCandidateInit[] = []; // ours, before the call has an id
let ringTimer = 0;
let pingTimer = 0;
let statsTimer = 0;
let disconnectTimer = 0;
let endedTimer = 0;

/** The live connection's numbers (resolution, frame rate, bitrate…), for "Call quality". */
export async function callStats(): Promise<RTCStatsReport | null> {
    try {
        return pc ? await pc.getStats() : null;
    } catch {
        return null;
    }
}

export function setCallUser(user: { id: number; name: string } | null) {
    me = user;
}

const supported = () =>
    typeof window !== 'undefined' &&
    'RTCPeerConnection' in window &&
    !!navigator.mediaDevices?.getUserMedia;

export function callsSupported(): boolean {
    return supported();
}

function audioConstraints(): MediaTrackConstraints {
    return {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
    };
}

function videoConstraints(
    facing: 'user' | 'environment',
): MediaTrackConstraints {
    return {
        facingMode: facing,
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
    };
}

async function getMedia(video: boolean): Promise<MediaStream> {
    try {
        return await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints(),
            video: video ? videoConstraints('user') : false,
        });
    } catch (e) {
        const name = e instanceof DOMException ? e.name : '';

        if (video && name !== 'NotAllowedError') {
            // No camera (or it's busy): go on as a voice call.
            return navigator.mediaDevices.getUserMedia({
                audio: audioConstraints(),
                video: false,
            });
        }

        throw new Error(
            name === 'NotAllowedError'
                ? video
                    ? 'Allow the microphone and camera to make video calls.'
                    : 'Allow the microphone to make calls.'
                : 'The microphone isn’t available.',
        );
    }
}

function videoSender(): RTCRtpSender | null {
    return (
        pc?.getTransceivers().find((t) => t.receiver.track.kind === 'video')
            ?.sender ?? null
    );
}

async function makeConnection(): Promise<RTCPeerConnection> {
    const conn = new RTCPeerConnection({
        iceServers: await iceServers(),
        bundlePolicy: 'max-bundle',
    });
    const remote = new MediaStream();
    set({ remoteStream: remote });

    conn.ontrack = (e) => {
        if (!remote.getTracks().includes(e.track)) {
            remote.addTrack(e.track);
            set({ remoteStream: remote });
        }
    };

    conn.onicecandidate = (e) => {
        if (!e.candidate) {
            return;
        }

        const c = e.candidate.toJSON();

        if (state.call) {
            queueIce(c);
        } else {
            outgoingIce.push(c);
        }
    };

    conn.onconnectionstatechange = () => {
        const s = conn.connectionState;

        if (s === 'connected') {
            window.clearTimeout(disconnectTimer);
            tones.stop();
            set({
                phase: 'active',
                connectedAt: state.connectedAt ?? Date.now(),
            });
            void checkStats();
        } else if (s === 'disconnected') {
            set({ phase: 'reconnecting' });
            // A few seconds to come back by itself, then try a fresh route.
            window.clearTimeout(disconnectTimer);
            disconnectTimer = window.setTimeout(() => void restartIce(), 4000);
        } else if (s === 'failed') {
            set({ phase: 'reconnecting' });
            void restartIce();
        }
    };

    pc = conn;

    return conn;
}

/** Network changed or dropped: the caller makes a fresh connection offer (no new call). */
async function restartIce() {
    if (
        !pc ||
        !state.call ||
        !state.outgoing ||
        pc.signalingState !== 'stable'
    ) {
        return;
    }

    try {
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        await signal('offer', {
            cipher: await lock(JSON.stringify(pc.localDescription)),
        });
    } catch {
        // tried; the next change tries again
    }
}

async function lock(text: string): Promise<Cipher> {
    return encryptFor(
        state.call?.conversation_id ?? pendingConversation,
        text,
        {
            myUserId: me?.id ?? 0,
            notifications: false,
        },
    );
}

async function unlock(
    cipher: Cipher,
    fromUserId: number,
): Promise<RTCSessionDescriptionInit> {
    const text = await decrypt(
        state.call?.conversation_id ?? pendingConversation,
        fromUserId,
        cipher,
    );

    return JSON.parse(text) as RTCSessionDescriptionInit;
}

let pendingConversation = 0;

async function signal(
    type: 'ice' | 'offer' | 'answer' | 'state',
    data: Record<string, unknown>,
) {
    if (!state.call) {
        return;
    }

    try {
        await api(`/calls/${state.call.id}/signal`, 'POST', {
            device_id: deviceId,
            type,
            data,
        });
    } catch {
        // a lost hint; the connection copes
    }
}

// Our candidates go out in small batches (one request instead of a dozen at once).
let iceBatch: RTCIceCandidateInit[] = [];
let iceTimer = 0;

function queueIce(c: RTCIceCandidateInit) {
    iceBatch.push(c);
    window.clearTimeout(iceTimer);
    iceTimer = window.setTimeout(() => {
        const candidates = iceBatch;
        iceBatch = [];

        if (candidates.length) {
            void signal('ice', { candidates });
        }
    }, 200);
}

async function addIce(c: RTCIceCandidateInit) {
    if (!pc || !pc.remoteDescription) {
        pendingIce.push(c);

        return;
    }

    try {
        await pc.addIceCandidate(c);
    } catch {
        // stale candidate
    }
}

async function flushIce() {
    const list = pendingIce;
    pendingIce = [];

    for (const c of list) {
        await addIce(c);
    }
}

// ---------------------------------------------------------------- calling

export async function startCall(
    conversationId: number,
    peer: { id: number; name: string },
    media: Media,
) {
    if (state.phase !== 'idle' && state.phase !== 'ended') {
        throw new Error('You’re already in a call.');
    }

    if (!supported()) {
        throw new Error('Calls don’t work in this browser.');
    }

    reset();
    deviceId = (await myDevice()).id;
    pendingConversation = conversationId;
    const local = await getMedia(media === 'video');
    const hasVideo = local.getVideoTracks().length > 0;
    set({
        phase: 'outgoing',
        outgoing: true,
        peer,
        localStream: local,
        camera: hasVideo,
        speaker: hasVideo,
        facing: 'user',
    });

    try {
        const conn = await makeConnection();
        conn.addTransceiver(local.getAudioTracks()[0], {
            direction: 'sendrecv',
            streams: [local],
        });
        conn.addTransceiver(hasVideo ? local.getVideoTracks()[0] : 'video', {
            direction: 'sendrecv',
            streams: [local],
        });

        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);
        const cipher = await lock(JSON.stringify(conn.localDescription));
        tones.ringback();

        const r = await api<{ call: CallInfo }>(
            `/chat/${conversationId}/call`,
            'POST',
            {
                media: hasVideo ? 'video' : 'audio',
                device_id: deviceId,
                offer: cipher,
            },
        );

        if (r.call.status === 'busy') {
            tones.busy();
            finish(`${peer.name} is on another call.`);

            return;
        }

        set({ call: r.call });
        const early = outgoingIce;
        outgoingIce = [];
        early.forEach(queueIce);
        startTimers();
        void native.started();

        // No answer: it stops ringing (a missed call for them).
        ringTimer = window.setTimeout(() => {
            if (state.phase === 'outgoing') {
                void hangUp('No answer');
            }
        }, RING_MS);
    } catch (e) {
        tones.stop();
        finish(null);
        throw e;
    }
}

/** A call ringing here (from the live channel, or found when the app opened). */
export function incoming(call: CallInfo) {
    if (!me || call.callee.id !== me.id || call.status !== 'ringing') {
        return;
    }

    if (state.call?.id === call.id) {
        // Already ringing: keep the newest details (the offer, early candidates).
        set({ call: { ...state.call, ...call } });

        return;
    }

    if (state.phase !== 'idle' && state.phase !== 'ended') {
        return; // the server says "busy" to the caller anyway
    }

    reset();
    pendingConversation = call.conversation_id;
    pendingIce = [...(call.caller_ice ?? [])];
    set({
        phase: 'incoming',
        outgoing: false,
        call,
        peer: call.caller,
        camera: false,
    });
    tones.ring();

    ringTimer = window.setTimeout(() => {
        if (state.phase === 'incoming' && state.call?.id === call.id) {
            finish('Missed call');
        }
    }, RING_MS + 5_000);
}

/** Pick up. With video if it's a video call (and the camera is allowed). */
export async function answer(withVideo?: boolean) {
    const call = state.call;

    if (state.phase !== 'incoming' || !call) {
        return;
    }

    tones.stop();
    set({ phase: 'connecting' });

    try {
        deviceId = (await myDevice()).id;
        let full = call;

        if (!full.offer) {
            full = (await api<{ call: CallInfo }>(`/calls/${call.id}`)).call;
            pendingIce = [...pendingIce, ...(full.caller_ice ?? [])];
        }

        if (!full.offer || full.status !== 'ringing') {
            finish('That call has ended.');

            return;
        }

        const wantVideo = withVideo ?? full.media === 'video';
        const local = await getMedia(wantVideo);
        const hasVideo = local.getVideoTracks().length > 0;
        set({
            localStream: local,
            camera: hasVideo,
            speaker: hasVideo,
            remoteCamera: full.media === 'video',
        });

        const conn = await makeConnection();
        await conn.setRemoteDescription(
            await unlock(full.offer, full.caller.id),
        );

        for (const t of conn.getTransceivers()) {
            t.direction = 'sendrecv';
            const kind = t.receiver.track.kind;
            const track =
                kind === 'audio'
                    ? local.getAudioTracks()[0]
                    : (local.getVideoTracks()[0] ?? null);
            await t.sender.replaceTrack(track);
            t.sender.setStreams?.(local);
        }

        const desc = await conn.createAnswer();
        await conn.setLocalDescription(desc);
        const cipher = await lock(JSON.stringify(conn.localDescription));
        await flushIce();

        const r = await api<{ call: CallInfo }>(
            `/calls/${call.id}/answer`,
            'POST',
            {
                device_id: deviceId,
                answer: cipher,
            },
        );
        set({ call: r.call });
        const mine = outgoingIce;
        outgoingIce = [];
        mine.forEach(queueIce);
        startTimers();
        void native.started();

        if (!hasVideo && full.media === 'video') {
            void signal('state', { camera: false });
        }
    } catch (e) {
        finish(e instanceof Error ? e.message : 'Couldn’t answer.');
    }
}

export async function decline() {
    const call = state.call;

    if (!call) {
        return;
    }

    tones.stop();
    finish(null);

    try {
        await api(`/calls/${call.id}/decline`, 'POST');
    } catch {
        // it rings out by itself
    }
}

export async function hangUp(text: string | null = 'Call ended') {
    const call = state.call;
    finish(text);

    if (call) {
        try {
            await api(`/calls/${call.id}/end`, 'POST');
        } catch {
            // the server ends quiet calls by itself
        }
    }
}

// ---------------------------------------------------------------- live events

/** From this person's own channel (see components/call/call-live.tsx). */
export async function onAnswered(call: CallInfo, answerCipher?: Cipher | null) {
    if (state.call?.id !== call.id) {
        return;
    }

    if (!state.outgoing) {
        // Ringing here, but answered on another of my devices.
        if (call.answered_device !== deviceId && state.phase === 'incoming') {
            tones.stop();
            finish(null);
        }

        return;
    }

    window.clearTimeout(ringTimer);
    tones.stop();
    set({ phase: 'connecting', call, remoteCamera: call.media === 'video' });

    try {
        // The answer is fetched (too big to send live).
        const cipher =
            answerCipher ??
            (await api<{ call: CallInfo }>(`/calls/${call.id}`)).call.answer;

        if (!cipher) {
            throw new Error('no answer');
        }

        await pc?.setRemoteDescription(await unlock(cipher, call.callee.id));
        await flushIce();
    } catch {
        void hangUp('The call couldn’t connect.');
    }
}

export function onEnded(call: CallInfo) {
    if (state.call?.id !== call.id || state.phase === 'ended') {
        return;
    }

    tones.stop();
    const text =
        call.status === 'declined'
            ? state.outgoing
                ? `${state.peer?.name ?? 'They'} declined`
                : null
            : call.status === 'missed'
              ? state.outgoing
                  ? 'No answer'
                  : 'Missed call'
              : 'Call ended';
    finish(text);
    tones.end();
}

export async function onSignal(e: {
    call_id: number;
    from_user: number;
    from_device: string;
    type: 'ice' | 'offer' | 'answer' | 'state';
    data: Record<string, unknown>;
}) {
    if (state.call?.id !== e.call_id) {
        return;
    }

    // Only from the device that's in the call (the caller's, or the one that answered).
    const expected = state.outgoing
        ? state.call.answered_device
        : state.call.caller_device;

    if (expected && e.from_device !== expected) {
        return;
    }

    // Big ones (a new connection offer/answer) are fetched.
    if (typeof e.data.ref === 'string') {
        try {
            const kept = await api<{ data: Record<string, unknown> }>(
                `/calls/${e.call_id}/signals/${e.data.ref}`,
            );
            e = { ...e, data: kept.data };
        } catch {
            return;
        }
    }

    switch (e.type) {
        case 'ice':
            for (const c of Array.isArray(e.data.candidates)
                ? (e.data.candidates as RTCIceCandidateInit[])
                : [e.data as RTCIceCandidateInit]) {
                await addIce(c);
            }

            break;
        case 'offer':
            // A fresh route from the caller (network changed).
            if (pc && e.data.cipher) {
                try {
                    await pc.setRemoteDescription(
                        await unlock(e.data.cipher as Cipher, e.from_user),
                    );
                    const desc = await pc.createAnswer();
                    await pc.setLocalDescription(desc);
                    await signal('answer', {
                        cipher: await lock(JSON.stringify(pc.localDescription)),
                    });
                    await flushIce();
                } catch {
                    // the caller tries again
                }
            }

            break;
        case 'answer':
            if (
                pc &&
                e.data.cipher &&
                pc.signalingState === 'have-local-offer'
            ) {
                try {
                    await pc.setRemoteDescription(
                        await unlock(e.data.cipher as Cipher, e.from_user),
                    );
                    await flushIce();
                } catch {
                    // next restart
                }
            }

            break;
        case 'state':
            onState(e.data);
            break;
    }
}

function onState(d: Record<string, unknown>) {
    if (typeof d.camera === 'boolean') {
        set({ remoteCamera: d.camera });
    }

    if (typeof d.muted === 'boolean') {
        set({ remoteMuted: d.muted });
    }

    if (d.upgrade === 'request') {
        set({ videoRequest: 'incoming', remoteCamera: true });
    } else if (d.upgrade === 'accept') {
        set({ videoRequest: null, remoteCamera: true });
    } else if (d.upgrade === 'decline') {
        set({ videoRequest: null, endedText: null });
        // They'd rather not: back to a voice call.
        void setCamera(false, false);
        notify(`${state.peer?.name ?? 'They'} didn’t switch to video.`);
    } else if (d.upgrade === 'cancel') {
        set({ videoRequest: null, remoteCamera: false });
    }

    if (d.restart === 'please') {
        void restartIce();
    }
}

let noticeListener: ((text: string) => void) | null = null;

export function onCallNotice(fn: (text: string) => void) {
    noticeListener = fn;
}

function notify(text: string) {
    noticeListener?.(text);
}

// ---------------------------------------------------------------- controls

export function toggleMute() {
    const muted = !state.muted;
    state.localStream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    set({ muted });
    void signal('state', { muted });
}

/** Camera on or off. Off releases the camera (the light goes off). */
export async function setCamera(on: boolean, tell = true) {
    const sender = videoSender();
    const local = state.localStream;

    if (!sender || !local) {
        return;
    }

    if (on) {
        try {
            const cam = await navigator.mediaDevices.getUserMedia({
                video: videoConstraints(state.facing),
            });
            const track = cam.getVideoTracks()[0];
            local.getVideoTracks().forEach((t) => {
                t.stop();
                local.removeTrack(t);
            });
            local.addTrack(track);
            await sender.replaceTrack(track);
            set({ camera: true, localStream: local });

            if (!state.speaker) {
                void setSpeaker(true);
            }
        } catch {
            notify('The camera isn’t available.');

            return;
        }
    } else {
        local.getVideoTracks().forEach((t) => {
            t.stop();
            local.removeTrack(t);
        });
        await sender.replaceTrack(null);
        set({ camera: false, localStream: local });
    }

    void native.updated();

    if (tell) {
        void signal('state', { camera: on });
    }
}

/** In a voice call: turn my camera on and ask them to switch to video too. */
export async function requestVideo() {
    await setCamera(true, false);

    if (state.camera) {
        set({ videoRequest: state.remoteCamera ? null : 'outgoing' });
        void signal('state', {
            camera: true,
            upgrade: state.remoteCamera ? 'accept' : 'request',
        });
    }
}

export async function acceptVideo() {
    set({ videoRequest: null });
    await setCamera(true, false);
    void signal('state', {
        camera: state.camera,
        upgrade: state.camera ? 'accept' : 'decline',
    });
}

export function declineVideo() {
    set({ videoRequest: null, remoteCamera: false });
    void signal('state', { upgrade: 'decline' });
}

export function cancelVideoRequest() {
    set({ videoRequest: null });
    void setCamera(false, false);
    void signal('state', { camera: false, upgrade: 'cancel' });
}

/** Front ↔ back camera. */
export async function flipCamera() {
    const facing = state.facing === 'user' ? 'environment' : 'user';
    const sender = videoSender();
    const local = state.localStream;

    if (!sender || !local || !state.camera) {
        return;
    }

    try {
        // Some phones can't open two cameras at once: let go of the current one first.
        local.getVideoTracks().forEach((t) => {
            t.stop();
            local.removeTrack(t);
        });
        const cam = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints(facing),
        });
        const track = cam.getVideoTracks()[0];
        local.addTrack(track);
        await sender.replaceTrack(track);
        set({ facing, localStream: local });
    } catch {
        notify('This device has only one camera.');
        void setCamera(true, false);
    }
}

export async function setSpeaker(on: boolean) {
    set({ speaker: on });
    await native.speaker(on);
}

export function setMinimized(minimized: boolean) {
    set({ minimized });
}

export function setPip(pip: boolean) {
    set({ pip });
}

// ---------------------------------------------------------------- housekeeping

function startTimers() {
    window.clearInterval(pingTimer);
    pingTimer = window.setInterval(() => {
        if (
            state.call &&
            (state.phase === 'active' ||
                state.phase === 'reconnecting' ||
                state.phase === 'connecting' ||
                state.phase === 'outgoing')
        ) {
            void api<{ call: CallInfo }>(`/calls/${state.call.id}/ping`, 'POST')
                .then((r) => {
                    if (
                        r.call.status !== 'active' &&
                        r.call.status !== 'ringing'
                    ) {
                        onEnded(r.call);
                    }
                })
                .catch(() => undefined);
        }
    }, 25_000);

    window.clearInterval(statsTimer);
    statsTimer = window.setInterval(() => void checkStats(), 4000);
}

/** Connection quality, and whether the relay is being used. */
async function checkStats() {
    if (!pc || state.phase !== 'active') {
        return;
    }

    try {
        const stats = await pc.getStats();
        let rtt = 0;
        let lost = 0;
        let received = 0;
        let relayed = false;
        let localCandidate = '';

        stats.forEach((s: Record<string, unknown>) => {
            if (
                s.type === 'candidate-pair' &&
                s.state === 'succeeded' &&
                (s.nominated || s.selected)
            ) {
                rtt = Number(s.currentRoundTripTime ?? 0);
                localCandidate =
                    typeof s.localCandidateId === 'string'
                        ? s.localCandidateId
                        : '';
            }

            if (s.type === 'inbound-rtp') {
                lost += Number(s.packetsLost ?? 0);
                received += Number(s.packetsReceived ?? 0);
            }
        });

        stats.forEach((s: Record<string, unknown>) => {
            if (s.id === localCandidate && s.candidateType === 'relay') {
                relayed = true;
            }
        });

        const loss = received + lost > 0 ? lost / (received + lost) : 0;
        set({ quality: rtt > 0.6 || loss > 0.08 ? 'poor' : 'good', relayed });
    } catch {
        // no stats on this browser
    }
}

function finish(text: string | null) {
    // Whatever ended it (timed out, no answer, hung up…), the ringing stops.
    tones.stop();
    window.clearTimeout(ringTimer);
    window.clearTimeout(iceTimer);
    iceBatch = [];
    window.clearInterval(pingTimer);
    window.clearInterval(statsTimer);
    window.clearTimeout(disconnectTimer);
    const call = state.call;

    pc?.getSenders().forEach((s) => s.track?.stop());
    pc?.close();
    pc = null;
    state.localStream?.getTracks().forEach((t) => t.stop());
    pendingIce = [];
    outgoingIce = [];

    if (call || state.phase !== 'idle') {
        void native.ended(call?.id ?? null);
    }

    if (!text) {
        tones.stop();
        set({ ...idle });

        return;
    }

    set({ ...idle, phase: 'ended', peer: state.peer, call, endedText: text });
    window.clearTimeout(endedTimer);
    endedTimer = window.setTimeout(() => {
        if (state.phase === 'ended') {
            set({ ...idle });
        }
    }, 2500);
}

function reset() {
    window.clearTimeout(endedTimer);
    set({ ...idle });
}

// ---------------------------------------------------------------- the phone (Android app)

const native = {
    async started() {
        const api = await callNative();

        if (!api || !state.call) {
            return;
        }

        await api.callStarted({
            callId: String(state.call.id),
            name: state.peer?.name ?? 'Call',
            video: state.camera,
        });
        await api.setSpeaker({ on: state.speaker });
        await api.setVideoMode({ on: state.camera || state.remoteCamera });
        await api.setProximity({ on: !state.camera && !state.speaker });
    },
    async updated() {
        const api = await callNative();

        if (!api || !state.call) {
            return;
        }

        await api.callUpdated({
            name: state.peer?.name ?? 'Call',
            video: state.camera,
        });
        await api.setVideoMode({ on: state.camera || state.remoteCamera });
        await api.setProximity({ on: !state.camera && !state.speaker });
    },
    async speaker(on: boolean) {
        const api = await callNative();

        if (!api) {
            return;
        }

        await api.setSpeaker({ on });
        await api.setProximity({ on: !on && !state.camera });
    },
    async ended(callId: number | null) {
        const api = await callNative();
        await api?.callEnded({ callId: callId ? String(callId) : undefined });
    },
};
