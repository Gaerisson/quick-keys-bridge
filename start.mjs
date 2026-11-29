import { createApp } from './app.mjs';

try {
  const server = await createApp({ dataDir: process.env.DATA_DIR || './data', password: process.env.WEB_PASSWORD });
  const port = Number(process.env.PORT || 8080);
  const bind = process.env.HOST || '127.0.0.1';
  server.on('error', (error) => {
    console.error(`Serveur web indisponible (${error.code ?? 'erreur'}).`);
    process.exit(1);
  });
  server.listen(port, bind, () => console.log(`Quick Keys Bridge · ${bind}:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
