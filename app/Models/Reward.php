<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Something people can spend points on (set up by an admin). */
class Reward extends Model
{
    protected $fillable = ['title', 'description', 'cost', 'stock', 'active'];

    protected function casts(): array
    {
        return ['cost' => 'integer', 'stock' => 'integer', 'active' => 'boolean'];
    }
}
