<?php

namespace App\Services\SmartThings;

use RuntimeException;

/** SmartThings answered 401: the token expired or was deleted. */
class TokenRejected extends RuntimeException {}
