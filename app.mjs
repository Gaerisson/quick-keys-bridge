import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Bridge, probe, validateConfig } from './bridge.mjs';
import { connectHardware } from './hardware.mjs';

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/dashboard.js': ['dashboard.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/logo.svg': ['logo.svg', 'image/svg+xml'],
};

const digest = (value) => createHash('sha256').update(value).digest();

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) {
      request.resume();
      throw new Error('Requête trop volumineuse.');
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sameOrigin(candidate, origin) {
  try { return new URL(String(candidate).trim()).origin === origin; } catch { return false; }
}

/** Configuration renvoyée à la WebUI : le jeton Home Assistant ne quitte jamais le serveur. */
function publicConfig(config) {
  if (!config) return {};
  if (!config.ha) return config;
  const { token, ...ha } = config.ha;
  return { ...config, ha: { ...ha, hasToken: Boolean(token) } };
}

export async function createApp({ dataDir, password, hardwareFactory = connectHardware }) {
  if (password && password.length < 12) throw new Error('WEB_PASSWORD doit contenir au moins 12 caractères.');
  const auth = password ? digest(`admin:${password}`) : null;
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const configPath = join(dataDir, 'config.json');
  let config;
  try {
    config = validateConfig(JSON.parse(await readFile(configPath, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Impossible de lire la configuration enregistrée.');
  }

  const files = new Map(await Promise.all(Object.entries(assets).map(async ([route, [file, type]]) => [
    route, { body: await readFile(new URL(`./web/${file}`, import.meta.url)), type },
  ])));
  const bridge = new Bridge((frame) => hardware.render(frame));
  const hardware = hardwareFactory((direction) => bridge.turn(direction), (key, down = true) => (down === false ? bridge.release(key) : bridge.press(key)));
  hardware.render(bridge.frame);
  if (config) {
    bridge.configure(config);
    void bridge.refresh();
  }
  const poll = setInterval(() => void bridge.refresh(), 1500);
  const flush = setInterval(() => {
    bridge.observeQuickKeys({ radio: hardware.radio ?? null, battery: hardware.battery ?? null });
    bridge.tick();
    void bridge.refresh(false);
  }, 55);
  let saving = false;

  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const supplied = /^Basic ([a-z0-9+/=]+)$/i.exec(request.headers.authorization ?? '');
    if (auth && (!supplied || !timingSafeEqual(auth, digest(Buffer.from(supplied[1], 'base64'))))) {
      response.setHeader('WWW-Authenticate', 'Basic realm="Quick Keys", charset="UTF-8"');
      return json(response, 401, { error: 'Authentification requise.' });
    }

    const path = request.url.split('?')[0];
    if (request.method === 'GET' && path === '/api/status') {
      return json(response, 200, {
        denon: bridge.status, frame: bridge.frame,
        hardware: { state: hardware.state, message: hardware.message, transport: hardware.transport, battery: hardware.battery ?? null, radio: hardware.radio ?? null, slots: hardware.slots ?? [] },
      });
    }
    if (path === '/api/config' && request.method === 'GET') {
      return json(response, 200, publicConfig(config));
    }
    const pairing = /^\/api\/pairing(?:\/(\d+))?$/.exec(path);
    const writes = (request.method === 'PUT' && ['/api/config', '/api/display', '/api/dial'].includes(path)) || (pairing && ['POST', 'DELETE'].includes(request.method));
    if (writes) {
      const { origin, host, 'sec-fetch-site': fetchSite } = request.headers;
      const approvedOrigin = !origin || origin === `http://${host}` || origin === `https://${host}`;
      if (!approvedOrigin || (fetchSite && fetchSite !== 'same-origin') || request.headers['x-quick-keys'] !== 'config' || request.headers['content-type'] !== 'application/json') {
        return json(response, 403, { error: 'Requête de configuration refusée.' });
      }
    }
    if (pairing && ['POST', 'DELETE'].includes(request.method)) {
      let slot;
      try {
        slot = Number(request.method === 'POST' ? (await readBody(request))?.slot : pairing[1]);
      } catch { return json(response, 400, { error: 'Requête d’appairage invalide.' }); }
      if (![1, 2].includes(slot)) return json(response, 400, { error: 'Emplacement invalide : choisis 1 ou 2.' });
      try {
        return json(response, 200, request.method === 'POST' ? await hardware.pair(slot) : await hardware.unpair(slot));
      } catch (error) {
        return json(response, 409, { error: error.message || 'Opération impossible.' });
      }
    }
    if ((path === '/api/display' || path === '/api/dial') && request.method === 'PUT') {
      try {
        const { page, target } = await readBody(request);
        const selected = path === '/api/dial' ? bridge.selectDial(target) : bridge.selectPage(page);
        if (!selected) return json(response, 400, { error: 'Sélection du Quick Keys inconnue.' });
        if (page === 'sound' || page === 'sources') void bridge.refresh();
        return json(response, 200, { frame: bridge.frame });
      } catch {
        return json(response, 400, { error: 'Page OLED invalide.' });
      }
    }
    if (path === '/api/config' && request.method === 'PUT') {
      if (saving) return json(response, 409, { error: 'Un enregistrement est déjà en cours.' });
      saving = true;
      try {
        const input = await readBody(request);
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Configuration invalide.');
        // Champ jeton vide : on garde le jeton déjà enregistré pour la même instance Home Assistant.
        if (input.ha && !input.ha.token && config?.ha && sameOrigin(input.ha.url, config.ha.url)) input.ha = { ...input.ha, token: config.ha.token };
        const next = validateConfig(input);
        if (next.url !== config?.url) await probe(next);
        await writeFile(`${configPath}.tmp`, JSON.stringify(next), { mode: 0o600 });
        await rename(`${configPath}.tmp`, configPath);
        config = next;
        bridge.configure(next);
        void bridge.refresh();
        return json(response, 200, { saved: true });
      } catch (error) {
        const message = error.code || error instanceof SyntaxError ? 'Configuration invalide ou stockage indisponible.' : error.message;
        return json(response, 400, { error: message });
      } finally {
        saving = false;
      }
    }
    const file = files.get(path);
    if (request.method === 'GET' && file) {
      response.writeHead(200, { 'Content-Type': file.type });
      return response.end(file.body);
    }
    return json(response, 404, { error: 'Page introuvable.' });
  });
  server.on('close', () => {
    clearInterval(poll);
    clearInterval(flush);
    void hardware.stop();
  });
  return server;
}
