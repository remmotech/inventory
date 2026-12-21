<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('chat_device_keys', function (Blueprint $table) {
            // device: a phone/computer's chat key (WebCrypto). push: the Android app's
            // notification key (Android Keystore), tied to that phone's push token.
            $table->string('kind', 10)->default('device');
            $table->string('push_token', 4096)->nullable();
        });

        Schema::table('conversation_user', function (Blueprint $table) {
            // People who joined later see messages from here on, until a member shares the history.
            $table->unsignedBigInteger('history_from_id')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('conversation_user', fn (Blueprint $table) => $table->dropColumn('history_from_id'));
        Schema::table('chat_device_keys', fn (Blueprint $table) => $table->dropColumn(['kind', 'push_token']));
    }
};
