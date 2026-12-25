const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'WEBSOCKET']);

export function createLocalOriginGuard({ allowedOrigins, allowedHosts, logger }) {
  return (req, res, next) => {
    const origin = req.headers?.origin;
    const host = req.headers?.host;
    const sameOriginFetch = !origin && req.headers?.['sec-fetch-site'] === 'same-origin';
    if ((allowedOrigins.has(origin) || sameOriginFetch) && allowedHosts.has(host)) return next();
    logger.warn('[Security] Unauthorized origin attempt', {
      origin: origin || 'none', host: host || 'none', ip: req.ip || req.socket.remoteAddress
    });
    return res.status(403).json({ error: 'Local app origin required.' });
  };
}

export function createErrorReportHandler(logger) {
  return (req, res) => {
    const body = req.body || {};
    const code = typeof body.code === 'string' && /^[A-Z0-9_-]{1,64}$/.test(body.code) ? body.code : 'UNKNOWN';
    const status = Number.isInteger(body.status) && body.status >= 100 && body.status <= 599 ? body.status : null;
    const method = allowedMethods.has(body.method) ? body.method : 'UNKNOWN';
    // Never log client supplied paths: dynamic route segments may identify users
    // or other private resources, even when the path looks like an API route.
    const path = 'unknown';
    const version = typeof body.version === 'string' && /^\d+\.\d+\.\d+$/.test(body.version) ? body.version : 'unknown';
    logger.info('Anonymized client error report', { code, status, method, path, version });
    return res.status(202).json({ accepted: true });
  };
}
