<?php

namespace App\Support;

class Media
{
    public static function url(?string $path): ?string
    {
        if (! $path) {
            return null;
        }

        if (
            str_starts_with($path, 'http://')
            || str_starts_with($path, 'https://')
            || str_starts_with($path, 'blob:')
            || str_starts_with($path, 'data:')
        ) {
            return $path;
        }

        $req = request();
        $host = $req->getHttpHost();
        $proto = strtolower((string) $req->header('X-Forwarded-Proto', ''));
        $scheme = in_array($proto, ['http', 'https'], true) ? $proto : $req->getScheme();
        $origin = $host ? ($scheme.'://'.$host) : rtrim((string) config('app.url', 'http://127.0.0.1:8000'), '/');

        return $origin.'/'.ltrim($path, '/');
    }
}
