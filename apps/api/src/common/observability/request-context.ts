import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { logEvent } from './log';


/** Accept an incoming x-request-id only when it is short and plain, so logs cannot be filled with junk. */
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

export type RequestWithId = Request & { requestId: string };

/** Gives each request an id, echoes it in x-request-id, and logs one line when the response ends. */
export function requestContext(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.headers['x-request-id'];
    const requestId =
        typeof incoming === 'string' && SAFE_ID.test(incoming) ? incoming : randomUUID();
    
    (req as RequestWithId).requestId = requestId;
    res.setHeader('x-request-id', requestId);

    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
        logEvent('http_request', {
            requestId,
            method: req.method,
            path: req.path,
            status: res.statusCode,
            durationMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1e5) / 10,
        });
    });

    next();
}