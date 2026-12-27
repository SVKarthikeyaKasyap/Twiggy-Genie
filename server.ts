import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './src/backend/api/routes.ts';
import { handleMcpHttpRequest } from './src/backend/mcp/server.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Minimal safe request CORS for external MCP clients and REST consumers
  app.use((req, res, next) => {
    if (req.path === '/mcp') {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST, GET, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, Accept, mcp-session-id',
      );
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // 1. Remote Streamable HTTP MCP endpoint
  app.all('/mcp', handleMcpHttpRequest);

  // 2. Commerce REST API + Mandatory Evaluation Endpoint + Genie SSE
  app.use('/api', apiRouter);

  // 3. Frontend serving (Vite middleware in dev, built dist/ in production)
  const isProd = process.env['NODE_ENV'] === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] ?? '3000');
  app.listen(port, '0.0.0.0', () => {
    console.log(`Twiggy Genie server running at http://0.0.0.0:${port}`);
    console.log(`Remote MCP endpoint ready at http://0.0.0.0:${port}/mcp`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
