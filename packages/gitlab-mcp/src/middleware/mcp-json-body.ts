import express, { type RequestHandler, type Response } from 'express';

/** Answer a body above the limit with the JSON-RPC envelope a client can act on. */
export function sendBodyTooLarge(res: Response, limit: number): void {
  res.status(413).json({
    jsonrpc: '2.0',
    id: null,
    error: {
      code: -32600,
      message: `JSON request exceeds ${limit} bytes; configure MCP_REQUEST_BODY_LIMIT to raise the limit.`,
    },
  });
}

/** Parse admitted MCP messages once and report size errors in the JSON-RPC envelope. */
export function mcpJsonBodyParser(limit: number): RequestHandler {
  const parse = express.json({ limit });
  return (req, res, next) => {
    parse(req, res, (error: unknown) => {
      if (
        error &&
        typeof error === 'object' &&
        'type' in error &&
        error.type === 'entity.too.large'
      ) {
        sendBodyTooLarge(res, limit);
        return;
      }
      next(error);
    });
  };
}
