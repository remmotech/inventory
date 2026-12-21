<?php

namespace App\Services\Calls;

use App\Events\CallEvent;
use App\Events\ChatMessageSent;
use App\Models\Call;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use App\Services\Chat\Chat;
use App\Services\Push\Firebase;
use App\Services\Push\Pusher;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * Voice and video calls between two people. The server only sets calls up: who's calling,
 * ringing, answered, ended, and passing along the details the two devices swap to reach each
 * other. The call itself goes phone to phone, encrypted end to end (WebRTC); the opening
 * offer and answer are also encrypted on the devices, so the server can't step in between.
 */
class Calls
{
    /** Signals the devices may pass to each other. */
    public const SIGNALS = ['ice', 'offer', 'answer', 'state'];

    public function __construct(private Chat $chat, private Pusher $pusher, private Firebase $firebase) {}

    /**
     * @param  array<string, mixed>  $offer  encrypted on the caller's device
     */
    public function start(User $caller, Conversation $conversation, string $media, string $device, array $offer): Call
    {
        abort_unless($conversation->type === Conversation::DIRECT || $conversation->isSecure(), 422, 'Calls are for chats between two people.');
        abort_unless($this->chat->isMember($caller, $conversation), 403);
        $this->checkCipher($offer);

        $calleeId = $conversation->members()->where('users.id', '!=', $caller->id)->value('users.id');
        abort_unless($calleeId, 422, 'Nobody to call in this chat.');
        $callee = User::findOrFail($calleeId);

        $this->cleanup();

        if ($this->openCallOf($caller)) {
            throw ValidationException::withMessages(['call' => 'You’re already in a call.']);
        }

        // Busy: they're on another call. They see they missed one; the caller hears "busy".
        if ($this->openCallOf($callee)) {
            $call = Call::create([
                'conversation_id' => $conversation->id, 'caller_id' => $caller->id, 'callee_id' => $callee->id,
                'media' => $media, 'status' => 'busy', 'caller_device' => $device, 'ended_at' => now(),
            ]);
            $this->log($call, 'missed_call');
            \Illuminate\Support\defer(fn () => $this->missedPush($call));

            return $call;
        }

        $call = Call::create([
            'conversation_id' => $conversation->id, 'caller_id' => $caller->id, 'callee_id' => $callee->id,
            'media' => $media, 'status' => Call::RINGING, 'caller_device' => $device, 'offer' => $offer, 'caller_ice' => [],
        ]);
        $call->setRelation('caller', $caller)->setRelation('callee', $callee);

        // Kept small: the live connection takes about 10 KB per message, and the encrypted offer
        // is close to that. The callee's device fetches it (GET /calls/{id}).
        $this->broadcast(new CallEvent('incoming', ['call' => $call->present()], [$callee->id]));
        // Phones that are closed: ring them.
        \Illuminate\Support\defer(fn () => $this->ringPhones($call));

        return $call;
    }

    /** @param  array<string, mixed>  $answer  encrypted on the answering device */
    public function answer(User $user, Call $call, string $device, array $answer): Call
    {
        abort_unless($user->id === $call->callee_id, 403);
        $this->checkCipher($answer);

        $taken = Call::whereKey($call->id)->where('status', Call::RINGING)->update([
            'status' => Call::ACTIVE, 'answered_device' => $device, 'answered_at' => now(),
            'offer' => null, 'caller_ice' => null, 'answer' => json_encode($answer), 'updated_at' => now(),
        ]);

        if (! $taken) {
            throw ValidationException::withMessages(['call' => $call->fresh()->status === Call::ACTIVE ? 'Answered on another device.' : 'That call has ended.']);
        }

        $call->refresh()->load('caller', 'callee');
        // The caller's device fetches the answer (too big to send live).
        $this->broadcast(new CallEvent('answered', ['call' => $call->present()], [$call->caller_id, $call->callee_id]));
        \Illuminate\Support\defer(fn () => $this->stopRinging($call));

        return $call;
    }

    public function decline(User $user, Call $call): Call
    {
        abort_unless($user->id === $call->callee_id, 403);

        return $this->finish($call, 'declined', $user);
    }

    /** Hang up, or (the caller, while it rings) cancel: then it's a missed call. */
    public function end(User $user, Call $call): Call
    {
        abort_unless($call->involves($user), 403);

        return match ($call->status) {
            Call::ACTIVE => $this->finish($call, 'ended', $user),
            Call::RINGING => $user->id === $call->caller_id ? $this->finish($call, 'missed', $user) : $this->finish($call, 'declined', $user),
            default => $call,
        };
    }

    /**
     * Pass connection details to the other person's devices. While it rings, the caller's early
     * network candidates are also kept for a phone that opens after this.
     *
     * @param  array<string, mixed>  $data
     */
    public function signal(User $user, Call $call, string $device, string $type, array $data): void
    {
        abort_unless($call->involves($user) && $call->isOpen(), 410, 'That call has ended.');
        abort_unless(in_array($type, self::SIGNALS, true), 422);

        if (in_array($type, ['offer', 'answer'], true)) {
            $this->checkCipher($data['cipher'] ?? null);
        }

        if (strlen(json_encode($data)) > 64_000) {
            abort(422, 'Too much.');
        }

        // Only the two devices in the call (or, while ringing, the caller's).
        $fromCaller = $user->id === $call->caller_id;
        abort_unless($fromCaller ? $device === $call->caller_device : ($call->status === Call::RINGING || $device === $call->answered_device), 403);

        if ($type === 'ice' && $fromCaller && $call->status === Call::RINGING) {
            // Devices send their candidates in batches ({candidates: [...]}); one save per batch.
            $batch = isset($data['candidates']) && is_array($data['candidates']) ? array_values($data['candidates']) : [$data];

            DB::transaction(function () use ($call, $batch) {
                $fresh = Call::find($call->id);

                if ($fresh && $fresh->status === Call::RINGING) {
                    $fresh->forceFill(['caller_ice' => array_slice([...($fresh->caller_ice ?? []), ...$batch], 0, 40)])->save();
                }
            });
        }

        // New connection offers/answers are big: kept for two minutes, and only a pointer is
        // sent live (the other device fetches it).
        if (in_array($type, ['offer', 'answer'], true)) {
            $ref = (string) \Illuminate\Support\Str::uuid();
            self::store()->put("call-signal:{$call->id}:{$ref}", ['for' => $call->otherThan($user), 'data' => $data], 120);
            $data = ['ref' => $ref];
        }

        // "Still in the call": saved at most every 10 seconds (bursts of signals don't each save).
        if ($call->updated_at === null || $call->updated_at->lt(now()->subSeconds(10))) {
            $call->touch();
        }

        $this->broadcast(new CallEvent('signal', [
            'call_id' => $call->id, 'from_user' => $user->id, 'from_device' => $device, 'type' => $type, 'data' => $data,
        ], [$call->otherThan($user)]));
    }

    /**
     * A big signal (see above), for the person it was meant for.
     *
     * @return array<string, mixed>
     */
    public function fetchSignal(User $user, Call $call, string $ref): array
    {
        $kept = self::store()->get("call-signal:{$call->id}:{$ref}");
        abort_unless(is_array($kept) && $kept['for'] === $user->id, 404);

        return $kept['data'];
    }

    /** Still in the call (so a call whose phones vanished gets ended by cleanup). */
    public function ping(User $user, Call $call): Call
    {
        abort_unless($call->involves($user), 403);

        if ($call->isOpen() && ($call->updated_at === null || $call->updated_at->lt(now()->subSeconds(10)))) {
            $call->touch();
        }

        return $call;
    }

    /** A call ringing for me right now (a phone that opened from the ringing notification). */
    public function incomingFor(User $user): ?Call
    {
        $this->cleanup();

        // Only while it's still really ringing (not one that's about to be marked missed).
        return Call::with('caller', 'callee')->where('callee_id', $user->id)->where('status', Call::RINGING)
            ->where('created_at', '>', now()->subSeconds(Call::RING_SECONDS))->latest('id')->first();
    }

    /** Ringing too long → missed; a call nobody's checked in on for 2 minutes → ended. */
    public function cleanup(): int
    {
        $done = 0;

        Call::where('status', Call::RINGING)->where('created_at', '<', now()->subSeconds(Call::RING_SECONDS + 15))
            ->each(function (Call $call) use (&$done) {
                $this->finish($call, 'missed', null);
                $done++;
            });
        Call::where('status', Call::ACTIVE)->where('updated_at', '<', now()->subMinutes(2))
            ->each(function (Call $call) use (&$done) {
                $this->finish($call, 'ended', null);
                $done++;
            });

        return $done;
    }

    /**
     * How the devices reach each other: a public STUN server to learn their own address, and
     * this server's relay with a password that works for 12 hours (made from a shared secret,
     * so coturn needs no user list).
     *
     * @return list<array<string, mixed>>
     */
    public function iceServers(User $user): array
    {
        $servers = array_values(array_filter([config('inventory.calls.stun') ? ['urls' => config('inventory.calls.stun')] : null]));
        $host = config('inventory.calls.turn_host');
        $secret = config('inventory.calls.turn_secret');

        if ($host && $secret) {
            $username = (now()->addHours(12)->timestamp).':'.$user->id;
            $urls = ["turn:{$host}:3478?transport=udp", "turn:{$host}:3478?transport=tcp"];

            if (config('inventory.calls.turn_tls')) {
                $urls[] = "turns:{$host}:5349?transport=tcp";
            }

            $servers[] = [
                'urls' => $urls,
                'username' => $username,
                'credential' => base64_encode(hash_hmac('sha1', $username, $secret, true)),
            ];
        }

        return $servers;
    }

    private function openCallOf(User $user): ?Call
    {
        return Call::where(fn ($q) => $q->where('caller_id', $user->id)->orWhere('callee_id', $user->id))
            ->whereIn('status', [Call::RINGING, Call::ACTIVE])->first();
    }

    private function finish(Call $call, string $status, ?User $by): Call
    {
        $changed = Call::whereKey($call->id)->whereIn('status', [Call::RINGING, Call::ACTIVE])->update([
            'status' => $status, 'ended_at' => now(), 'ended_by' => $by?->id, 'offer' => null, 'caller_ice' => null, 'answer' => null, 'updated_at' => now(),
        ]);

        $call->refresh()->load('caller', 'callee');

        if (! $changed) {
            return $call;
        }

        $this->broadcast(new CallEvent('ended', ['call' => $call->present()], [$call->caller_id, $call->callee_id]));
        $this->log($call, $status === 'missed' ? 'missed_call' : 'call');

        \Illuminate\Support\defer(function () use ($call, $status) {
            $this->stopRinging($call);

            if ($status === 'missed') {
                $this->missedPush($call);
            }
        });

        return $call;
    }

    /** The note in the chat: "Missed voice call", "Video call · 4:12"… */
    private function log(Call $call, string $kind): void
    {
        $call->loadMissing('conversation', 'caller');
        $conversation = $call->conversation;
        $type = $call->media === 'video' ? 'video call' : 'voice call';
        $seconds = $call->seconds();
        $body = match ($call->status) {
            'ended' => ucfirst($type).' · '.self::length($seconds),
            'declined' => 'Declined '.$type,
            'busy', 'missed' => 'Missed '.$type,
            default => ucfirst($type),
        };

        $note = $conversation->messages()->create([
            'user_id' => $call->caller_id,
            'kind' => $kind,
            'body' => $body,
            'meta' => ['call_id' => $call->id, 'media' => $call->media, 'outcome' => $call->status, 'seconds' => $seconds],
            'expires_at' => $conversation->ttl_seconds ? now()->addSeconds($conversation->ttl_seconds) : null,
        ]);
        $note->setRelation('user', $call->caller);
        $conversation->forceFill(['last_message_at' => $note->created_at])->save();
        // The caller has seen their own call note.
        $conversation->members()->updateExistingPivot($call->caller_id, ['last_read_message_id' => $note->id]);

        $this->broadcast(new ChatMessageSent($note, $conversation->type, [$call->caller_id, $call->callee_id]));
    }

    public static function length(int $seconds): string
    {
        return $seconds >= 3600
            ? sprintf('%d:%02d:%02d', intdiv($seconds, 3600), intdiv($seconds % 3600, 60), $seconds % 60)
            : sprintf('%d:%02d', intdiv($seconds, 60), $seconds % 60);
    }

    /** Ring the callee's phones (the app shows a full-screen incoming call, even when closed). */
    private function ringPhones(Call $call): void
    {
        if (! $this->pusher->configured()) {
            return;
        }

        $call->loadMissing('caller', 'callee');

        foreach ($call->callee->pushDevices as $device) {
            try {
                $ok = $this->firebase->sendData($device->token, [
                    'type' => 'call',
                    'call_id' => (string) $call->id,
                    'conversation' => (string) $call->conversation_id,
                    'name' => $call->caller->name,
                    'media' => $call->media,
                    'url' => "/chat/{$call->conversation_id}",
                    'expires' => (string) $call->created_at->addSeconds(Call::RING_SECONDS)->timestamp,
                ], Call::RING_SECONDS);

                if (! $ok) {
                    $device->delete();
                }
            } catch (Throwable $e) {
                report($e);
            }
        }
    }

    /** Answered elsewhere, declined or over: the ringing on the callee's phones stops. */
    private function stopRinging(Call $call): void
    {
        if (! $this->pusher->configured()) {
            return;
        }

        foreach ($call->callee->pushDevices ?? [] as $device) {
            try {
                $this->firebase->sendData($device->token, ['type' => 'call-end', 'call_id' => (string) $call->id], 60);
            } catch (Throwable $e) {
                report($e);
            }
        }
    }

    private function missedPush(Call $call): void
    {
        if (! $this->pusher->configured()) {
            return;
        }

        $call->loadMissing('caller', 'callee');
        $type = $call->media === 'video' ? 'video call' : 'voice call';

        try {
            $this->pusher->send([$call->callee], "Missed {$type}", "{$call->caller->name} called you.", "/chat/{$call->conversation_id}");
        } catch (Throwable $e) {
            report($e);
        }
    }

    private function checkCipher(mixed $cipher): void
    {
        $ok = is_array($cipher) && isset($cipher['ct'], $cipher['iv'], $cipher['from'], $cipher['keys'])
            && is_array($cipher['keys']) && strlen(json_encode($cipher)) <= 64_000;

        if (! $ok) {
            throw ValidationException::withMessages(['cipher' => 'The call setup must be encrypted on the device.']);
        }
    }

    /** Short-lived call details: kept where request limits are counted (files), off the database. */
    private static function store(): \Illuminate\Contracts\Cache\Repository
    {
        return \Illuminate\Support\Facades\Cache::store(config('cache.limiter'));
    }

    /** Live delivery is best effort: never let a Reverb hiccup break a call record. */
    private function broadcast(object $event): void
    {
        try {
            broadcast($event);
        } catch (Throwable $e) {
            report($e);
        }
    }
}
