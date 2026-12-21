<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A phone's or computer's public key for secure chats (its private key never leaves it). */
class ChatDeviceKey extends Model
{
    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['last_used_at' => 'datetime'];
    }
}
