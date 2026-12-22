import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer } from 'ws';
import { aiRouter } from './aiRouter.js';
import { authRouter, invitesRouter } from './auth.js';
import { UPLOADS_DIR } from './db.js';
import { historyRouter } from './history.js';
import { levelGenRouter } from './levelGenRouter.js';
import { clearStaleGenerations } from './levelGenRunner.js';
import { clearStalePipelineRunStates } from './pipelineRunner.js';
import { uploadsRouter } from './uploads.js';
import { setupYjsWebSocket } from './yjsServer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3001);
const app = express();

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'wishwalk-server' });
});

app.use('/api/auth', authRouter);
app.use('/api/invites', invitesRouter);
app.use('/api/uploads', uploadsRouter);
app.use('/api/history', historyRouter);
app.use('/api/ai', aiRouter);
app.use('/api/levelgen', levelGenRouter);
app.use('/uploads', express.static(UPLOADS_DIR));

// Serve built client in production / Docker
const clientDistDir = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/ws')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[HTTP Error]', err);
  res.status(400).json({ error: err.message || '요청 처리 중 오류가 발생했습니다.' });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const { flush } = setupYjsWebSocket(wss);
clearStalePipelineRunStates();
clearStaleGenerations();

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', 'http://localhost');
  if (url.pathname === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`WishWalk server listening on http://0.0.0.0:${PORT}`);
});

function shutdown() {
  flush();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
