<?php

namespace App\Http\Controllers;

use App\Models\Call;
use App\Models\Conversation;
use App\Services\Calls\Calls;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Voice and video calls: setting them up (the call itself goes phone to phone). */
class CallController extends Controller
{
    public function __construct(private Calls $calls) {}

    /** How this device reaches the other one (STUN, and this server's relay). */
    public function ice(Request $request): JsonResponse
    {
        return response()->json(['ice_servers' => $this->calls->iceServers($request->user())]);
    }

    /** A call ringing for me right now, if any. */
    public function current(Request $request): JsonResponse
    {
        return response()->json(['call' => $this->calls->incomingFor($request->user())?->present($request->user())]);
    }

    public function start(Request $request, Conversation $conversation): JsonResponse
    {
        $data = $request->validate([
            'media' => ['required', Rule::in(['audio', 'video'])],
            'device_id' => ['required', 'string', 'max:64'],
            'offer' => ['required', 'array'],
        ]);

        $call = $this->calls->start($request->user(), $conversation, $data['media'], $data['device_id'], $data['offer']);

        return response()->json(['call' => $call->load('caller', 'callee')->present()], 201);
    }

    public function show(Request $request, Call $call): JsonResponse
    {
        abort_unless($call->involves($request->user()), 403);

        return response()->json(['call' => $call->load('caller', 'callee')->present($request->user())]);
    }

    public function answer(Request $request, Call $call): JsonResponse
    {
        $data = $request->validate(['device_id' => ['required', 'string', 'max:64'], 'answer' => ['required', 'array']]);

        return response()->json(['call' => $this->calls->answer($request->user(), $call, $data['device_id'], $data['answer'])->present()]);
    }

    public function decline(Request $request, Call $call): JsonResponse
    {
        return response()->json(['call' => $this->calls->decline($request->user(), $call)->present()]);
    }

    public function end(Request $request, Call $call): JsonResponse
    {
        return response()->json(['call' => $this->calls->end($request->user(), $call)->present()]);
    }

    public function signal(Request $request, Call $call): JsonResponse
    {
        $data = $request->validate([
            'device_id' => ['required', 'string', 'max:64'],
            'type' => ['required', Rule::in(Calls::SIGNALS)],
            'data' => ['required', 'array'],
        ]);
        $this->calls->signal($request->user(), $call, $data['device_id'], $data['type'], $data['data']);

        return response()->json(['ok' => true]);
    }

    public function fetchSignal(Request $request, Call $call, string $ref): JsonResponse
    {
        abort_unless($call->involves($request->user()) && preg_match('/^[0-9a-f-]{36}$/', $ref), 404);

        return response()->json(['data' => $this->calls->fetchSignal($request->user(), $call, $ref)]);
    }

    public function ping(Request $request, Call $call): JsonResponse
    {
        return response()->json(['call' => $this->calls->ping($request->user(), $call)->load('caller', 'callee')->present()]);
    }
}
