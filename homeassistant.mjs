// Commande d’une entité Home Assistant par son API REST locale
// (POST /api/services/<domaine>/<service>, jeton longue durée en Bearer).

export const SERVICES = Object.freeze(['toggle', 'turn_on', 'turn_off']);
export const ENTITY = /^[a-z_]+\.[a-z0-9_]+$/;

export async function callHomeAssistant({ url, token, entity }, service) {
  if (!SERVICES.includes(service) || !ENTITY.test(entity ?? '')) throw new Error('Commande Home Assistant invalide.');
  const domain = entity.split('.')[0];
  let response;
  try {
    response = await fetch(`${url}/api/services/${domain}/${service}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entity_id: entity }),
      signal: AbortSignal.timeout(3500),
      redirect: 'error',
    });
  } catch {
    throw new Error('Home Assistant ne répond pas. Vérifie son adresse et le réseau.');
  }
  await response.body?.cancel();
  if (response.status === 401) throw new Error('Home Assistant refuse le jeton d’accès.');
  if (!response.ok) throw new Error(`Home Assistant a refusé la commande (HTTP ${response.status}).`);
}
