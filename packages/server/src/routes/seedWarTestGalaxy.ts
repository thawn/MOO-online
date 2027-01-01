import type { FastifyInstance } from 'fastify';
import { seedWarTestGalaxy } from '../services/seedScenarios.js';

export async function seedWarTestGalaxyRoute(app: FastifyInstance) {
  app.post('/api/seed_war_test_galaxy', async (_request, reply) => {
    if (process.env.E2E !== 'true') {
      return reply.status(404).send({ message: 'Seed endpoint only available during E2E testing' });
    }
    const data = await seedWarTestGalaxy();
    return reply.send(data);
  });
}
