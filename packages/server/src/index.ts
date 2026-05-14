import Fastify from 'fastify';
import cors from '@fastify/cors';
import { config } from './config.js';
import { newGalaxyRoute } from './routes/newGalaxy.js';
import { gameDataRoute } from './routes/gameData.js';
import { userInputRoute } from './routes/userInput.js';
import { nextTurnRoute } from './routes/nextTurn.js';

const app = Fastify({ logger: true });

await app.register(cors, { origin: true });

// Register routes
await app.register(newGalaxyRoute);
await app.register(gameDataRoute);
await app.register(userInputRoute);
await app.register(nextTurnRoute);

// Health check
app.get('/api/health', async () => ({ status: 'ok' }));

try {
  await app.listen({ port: config.port, host: config.host });
  console.log(`Server listening on http://${config.host}:${config.port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
