import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/server/app.js';
import { createApiRouter } from '../src/http/router.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';

const PORT = Number(process.env.PORT) || 3000;
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const dbPath = process.env.TICKETING_DB_PATH
  || resolve(projectRoot, 'data', 'event-ticketing.sqlite');
const repository = new SQLiteRepository({ dbPath });
const apiRouter = createApiRouter({ repository });
const server = createServer(createApp({ apiRouter }));

server.listen(PORT, () => {
  console.log(`Dev server running at http://localhost:${PORT} (SQLite: ${dbPath})`);
});

function shutdown() {
  server.close((error) => {
    repository.close();
    if (error) {
      console.error('Failed to close the HTTP server:', error);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
