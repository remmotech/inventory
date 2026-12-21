<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Secure chats: how long messages stay (seconds); null = they stay.
        Schema::table('conversations', function (Blueprint $table) {
            $table->unsignedInteger('ttl_seconds')->nullable();
        });

        Schema::table('messages', function (Blueprint $table) {
            $table->string('kind', 20)->default('text');          // text | timer (a "set to disappear after…" note)
            $table->unsignedBigInteger('reply_to_id')->nullable()->index();
            $table->json('cipher')->nullable();                    // secure chats: only encrypted text, per device
            $table->timestamp('edited_at')->nullable();
            $table->timestamp('deleted_at')->nullable();           // deleted for everyone
            $table->timestamp('expires_at')->nullable()->index();  // secure chats: disappears then
        });

        Schema::create('message_reactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('message_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('emoji', 16);
            $table->timestamps();
            $table->unique(['message_id', 'user_id']);
        });

        // "Delete for me".
        Schema::create('message_hidden', function (Blueprint $table) {
            $table->id();
            $table->foreignId('message_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['message_id', 'user_id']);
        });

        // Secure chats: each phone/computer's public key (the private key never leaves it).
        Schema::create('chat_device_keys', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->uuid('device_id');
            $table->text('public_key');
            $table->string('label', 120)->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'device_id']);
        });

        // Messages so far: stored encrypted from now on (at rest, with the app's key).
        DB::table('messages')->orderBy('id')->chunkById(200, function ($rows) {
            foreach ($rows as $row) {
                DB::table('messages')->where('id', $row->id)->update(['body' => Crypt::encryptString((string) $row->body)]);
            }
        });
    }

    public function down(): void
    {
        DB::table('messages')->orderBy('id')->chunkById(200, function ($rows) {
            foreach ($rows as $row) {
                try {
                    DB::table('messages')->where('id', $row->id)->update(['body' => Crypt::decryptString((string) $row->body)]);
                } catch (\Throwable) {
                    // already plain
                }
            }
        });

        Schema::dropIfExists('chat_device_keys');
        Schema::dropIfExists('message_hidden');
        Schema::dropIfExists('message_reactions');
        Schema::table('messages', function (Blueprint $table) {
            $table->dropColumn(['kind', 'reply_to_id', 'cipher', 'edited_at', 'deleted_at', 'expires_at']);
        });
        Schema::table('conversations', fn (Blueprint $table) => $table->dropColumn('ttl_seconds'));
    }
};
