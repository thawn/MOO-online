import type { FastifyInstance } from 'fastify';
import { seedTestGalaxy } from '../services/seedScenarios.js';

export async function seedTestGalaxyRoute(app: FastifyInstance) {
  app.post('/api/seed_test_galaxy', async (request, reply) => {
    if (process.env.E2E !== 'true') {
      return reply.status(404).send({ message: 'Seed endpoint only available during E2E testing' });
    }
    const data = await seedTestGalaxy((request.body ?? {}) as Record<string, unknown>);
    return reply.send(data);
  });
}
