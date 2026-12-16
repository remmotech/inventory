<?php

namespace App\Services;

use RuntimeException;

/** A lookup service said "too many requests" (daily or burst limit). */
class LookupLimitReached extends RuntimeException {}
