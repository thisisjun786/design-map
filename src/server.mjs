import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { buildBundle } from './build.mjs';
import { isValidProjectId, loadRegistry, resolveDataDir } from './projects.mjs';
import { STATUSES, effectiveDialogue, loadDesignMap } from './schema.mjs';

const UI_TEMPLATE_PATH = fileURLToPath(new URL('./ui.html', import.meta.url));

const BASE_HEADERS = Object.freeze({
  'cache-control': 'no-cache',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
});

function sendJson(res, statusCode, payload, method = 'GET') {
  const body = `${JSON.stringify(payload)}\n`;
  res.writeHead(statusCode, {
    ...BASE_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(method === 'HEAD' ? undefined : body);
}

function sendHtml(res, statusCode, html, method = 'GET') {
  res.writeHead(statusCode, {
    ...BASE_HEADERS,
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
  });
  res.end(method === 'HEAD' ? undefined : html);
}

function summarizeProject(project) {
  try {
    const loaded = loadDesignMap(project.dir);
    const items = Array.isArray(loaded.map?.items) ? loaded.map.items : [];
    const decisions = Array.isArray(loaded.decisions?.entries) ? loaded.decisions.entries : [];

    const counts = {
      total: items.length,
      dialogue_needed: 0,
      shallow: 0,
      in_progress: 0,
      planned: 0,
      verified: 0,
      gate: 0,
    };

    for (const item of items) {
      if (STATUSES.includes(item?.status)) counts[item.status]++;
      if (effectiveDialogue(item, decisions) === 'needed') counts.dialogue_needed++;
    }
    for (const entry of decisions) {
      if (entry?.kind === 'gate') counts.gate++;
    }

    return {
      id: project.id,
      name: project.name,
      repo: project.repo ?? '',
      counts,
    };
  } catch (err) {
    return {
      id: project.id,
      name: project.name,
      repo: project.repo ?? '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function createRequestHandler(dataDir) {
  const resolvedDataDir = resolveDataDir(dataDir);
  const uiHtml = readFileSync(UI_TEMPLATE_PATH, 'utf8');

  return function handleRequest(req, res) {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.setHeader('allow', 'GET, HEAD');
      sendJson(res, 405, { error: 'Method not allowed' }, method);
      return;
    }

    let pathname;
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      pathname = url.pathname;
    } catch {
      sendJson(res, 400, { error: 'Invalid request URL' }, method);
      return;
    }

    if (pathname === '/' || pathname === '/index.html') {
      sendHtml(res, 200, uiHtml, method);
      return;
    }

    if (pathname === '/api/health') {
      try {
        const registry = loadRegistry(resolvedDataDir);
        sendJson(res, 200, { ok: true, projects: registry.projects.length }, method);
      } catch (err) {
        sendJson(
          res,
          500,
          { ok: false, error: err instanceof Error ? err.message : String(err) },
          method,
        );
      }
      return;
    }

    if (pathname === '/api/projects') {
      try {
        const registry = loadRegistry(resolvedDataDir);
        const projects = registry.projects.map(summarizeProject);
        sendJson(res, 200, { projects }, method);
      } catch (err) {
        sendJson(
          res,
          500,
          { error: err instanceof Error ? err.message : String(err) },
          method,
        );
      }
      return;
    }

    const bundleMatch = pathname.match(/^\/api\/projects\/(.+)\/bundle$/);
    if (bundleMatch) {
      let projectId;
      try {
        projectId = decodeURIComponent(bundleMatch[1]);
      } catch {
        sendJson(res, 400, { error: 'Invalid project id' }, method);
        return;
      }

      if (!isValidProjectId(projectId)) {
        sendJson(res, 400, { error: `Invalid project id "${projectId}"` }, method);
        return;
      }

      let registry;
      try {
        registry = loadRegistry(resolvedDataDir);
      } catch (err) {
        sendJson(
          res,
          500,
          { error: err instanceof Error ? err.message : String(err) },
          method,
        );
        return;
      }

      const project = registry.projects.find((p) => p.id === projectId);
      if (!project) {
        sendJson(res, 404, { error: `Project not found: "${projectId}"` }, method);
        return;
      }

      try {
        const loaded = loadDesignMap(project.dir);
        const bundle = buildBundle(loaded);
        sendJson(res, 200, bundle, method);
      } catch (err) {
        sendJson(
          res,
          500,
          { error: err instanceof Error ? err.message : String(err) },
          method,
        );
      }
      return;
    }

    sendJson(res, 404, { error: 'Not found' }, method);
  };
}

export async function startServer({
  dataDir,
  host = '127.0.0.1',
  port = 8796,
} = {}) {
  const resolvedDataDir = resolveDataDir(dataDir);
  const server = createServer(createRequestHandler(resolvedDataDir));

  await new Promise((resolvePromise, rejectPromise) => {
    const onError = (err) => {
      server.off('listening', onListening);
      rejectPromise(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolvePromise();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const displayHost = typeof addr === 'object' && addr && addr.address !== '::'
    ? addr.address
    : host;
  const url = `http://${displayHost}:${actualPort}`;

  const close = () =>
    new Promise((resolveClose, rejectClose) => {
      server.close((err) => {
        if (err) rejectClose(err);
        else resolveClose();
      });
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });

  return {
    server,
    url,
    host: displayHost,
    port: actualPort,
    dataDir: resolvedDataDir,
    close,
  };
}
