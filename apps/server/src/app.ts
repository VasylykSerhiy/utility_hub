import { toNodeHandler } from 'better-auth/node';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import morgan from 'morgan';

import { auth } from './auth';
import { ClientError } from './models/errors';
import { errorResponseHandler } from './responses';
import routes from './routes';
import { getPgErrorCode, PG_INVALID_TEXT_REPRESENTATION } from './utils/pg-error';

const app: express.Express = express();

app.use(morgan('tiny'));

const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins?.length ? allowedOrigins : true, credentials: true }));

app.all('/api/auth/*splat', toNodeHandler(auth));

app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/v1', routes);

app.use((_req, res) => {
  res.status(404).json({ message: 'Not found' });
});

app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof ClientError) {
    res.status(error.status || 400).json(errorResponseHandler.getClientErrorResponse(error));
    return;
  }

  if (getPgErrorCode(error) === PG_INVALID_TEXT_REPRESENTATION) {
    res.status(404).json({ message: 'Not found' });
    return;
  }

  console.error('Unhandled error:', error);
  res.status(500).json(errorResponseHandler.getServerErrorResponse(error));
});

export default app;
