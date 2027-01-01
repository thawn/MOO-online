import type { FastifyInstance } from 'fastify';
import { seedFastTestGalaxy } from '../services/seedScenarios.js';

export async function seedFastTestGalaxyRoute(app: FastifyInstance) {
  app.post('/api/seed_fast_test_galaxy', async (_request, reply) => {
    if (process.env.E2E !== 'true') {
      return reply.status(404).send({ message: 'Seed endpoint only available during E2E testing' });
    }
    const data = await seedFastTestGalaxy();
    return reply.send(data);
  });
}
