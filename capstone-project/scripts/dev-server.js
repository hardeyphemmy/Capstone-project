import { createServer } from 'node:http';
import { createApp } from '../src/server/app.js';

const PORT = Number(process.env.PORT) || 3000;
const server = createServer(createApp());

server.listen(PORT, () => {
  console.log(`Dev server running at http://localhost:${PORT}`);
});
