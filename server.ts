/**
 * File: server.ts
 * (1) What it does: Local and Cloud Run Express server on port 3000 that routes POST /api/plan
 *     to api/plan.ts and serves the Vite dev middleware (in dev) or built dist assets (in prod).
 * (2) What changes in the app if you edit it: Changes local API route wiring, server port,
 *     or static asset serving for the ProofClean full-stack runtime.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import planHandler from './api/plan.ts';
import replanHandler from './api/replan.ts';

/**
 * Function: startServer
 * (1) What it does: Initializes Express with JSON parsing, mounts POST /api/plan and
 *     POST /api/replan using the Vercel handlers, attaches Vite or static dist files, and listens on port 3000.
 * (2) What changes in the app if you edit it: Alters server startup, middleware ordering,
 *     or how /api/* requests are forwarded during development and preview.
 */
async function startServer(): Promise<void> {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);

  app.use(express.json({ limit: '256kb' }));

  app.post('/api/plan', async (req, res) => {
    await planHandler(req, res);
  });

  app.post('/api/replan', async (req, res) => {
    await replanHandler(req, res);
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`ProofClean server running on http://localhost:${port}`);
  });
}

startServer();
