import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { callHomeAssistant } from '../homeassistant.mjs';

test('calls the Home Assistant service with the bearer token and reports refusals', async () => {
  const seen = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen.push([req.method, req.url, req.headers.authorization, body]);
    res.statusCode = req.headers.authorization === 'Bearer good-test-token' ? 200 : 401;
    res.end('[]');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    await callHomeAssistant({ url, token: 'good-test-token', entity: 'switch.subwoofer' }, 'toggle');
    assert.deepEqual(seen[0], ['POST', '/api/services/switch/toggle', 'Bearer good-test-token', '{"entity_id":"switch.subwoofer"}']);
    await assert.rejects(callHomeAssistant({ url, token: 'bad', entity: 'switch.subwoofer' }, 'turn_on'), /jeton/);
    await assert.rejects(callHomeAssistant({ url, token: 'good-test-token', entity: 'switch.subwoofer' }, 'reboot'), /invalide/);
    await assert.rejects(callHomeAssistant({ url: 'http://127.0.0.1:9', token: 't', entity: 'switch.sub' }, 'toggle'), /ne répond pas/);
  } finally { server.close(); }
});
