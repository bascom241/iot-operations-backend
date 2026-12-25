import { createHash } from 'crypto';
import { Router } from 'express';
import helmet from 'helmet';
import openapi from './openapi.json';

export const docsRouter = Router();

const initializeScalar = `Scalar.createApiReference('#app', {
  url: '/openapi.json',
  persistAuth: false,
  showDeveloperTools: 'never'
})`;

const scriptHash = createHash('sha256').update(initializeScalar).digest('base64');

const docsPolicy = helmet.contentSecurityPolicy({
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", 'https://cdn.jsdelivr.net', `'sha256-${scriptHash}'`],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    fontSrc: ["'self'", 'data:'],
    connectSrc: ["'self'"],
    workerSrc: ["'self'", 'blob:'],
  },
});

docsRouter.get('/openapi.json', (_req, res) => {
  res.json(openapi);
});

docsRouter.get('/docs', docsPolicy, (_req, res) => {
  res.type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>POD IoT Operations API Reference</title>
  </head>
  <body>
    <div id="app"></div>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.89.0"></script>
    <script>${initializeScalar}</script>
  </body>
</html>`);
});
