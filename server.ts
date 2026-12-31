import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const verifyHashSchema = z.object({
  dataBase64: z.string().min(1).max(2_700_000),
  expectedSha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
  filename: z.string().min(1).max(255).optional(),
});

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '3mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'casetrace-server',
      timestamp: new Date().toISOString(),
    });
  });

  // Authoritative server-side SHA-256 verification helper for uploaded byte streams.
  app.post('/api/verify-hash', (req: Request, res: Response) => {
    const parsed = verifyHashSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid verification payload. Provide valid base64 data and a 64-character SHA-256 hex digest.',
      });
      return;
    }

    try {
      const normalizedExpected = parsed.data.expectedSha256.toLowerCase();
      const buffer = Buffer.from(parsed.data.dataBase64, 'base64');
      if (buffer.byteLength > 2_000_000) {
        res.status(413).json({ error: 'Payload exceeds the 2 MB verification limit.' });
        return;
      }

      const serverSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const expectedBuf = Buffer.from(normalizedExpected, 'hex');
      const actualBuf = Buffer.from(serverSha256, 'hex');
      const matches =
        expectedBuf.length === actualBuf.length &&
        crypto.timingSafeEqual(expectedBuf, actualBuf);

      res.json({
        serverSha256,
        expectedSha256: normalizedExpected,
        matches,
        byteLength: buffer.byteLength,
        verifiedAt: new Date().toISOString(),
        disclaimer:
          'A matching SHA-256 digest confirms byte-level consistency with the recorded upload hash only. It does not establish authenticity, chain of custody prior to upload, or lawful collection.',
      });
    } catch {
      res.status(500).json({ error: 'Unable to compute SHA-256 digest for the provided payload.' });
    }
  });

  app.use('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Server error:', err.message);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CaseTrace server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CaseTrace server:', err);
  process.exit(1);
});
