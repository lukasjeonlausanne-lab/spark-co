// Cloudflare Workers entry point for Spark & Co.
// Cloudflare serves the files in public/ directly. Sign-in, the API and the
// Privacy and Terms pages run through the same Express app as on Render.
import { handleAsNodeRequest } from 'cloudflare:node';
import { createApp } from './server.js';
import privacy from './public/privacy.html';
import terms from './public/terms.html';

// One app per site address (for example the workers.dev address and a custom domain),
// so sign-in always returns to the address the person started on.
const ports = new Map();
let nextPort = 3100;

function portFor(origin, env) {
  let port = ports.get(origin);
  if (!port) {
    const vars = Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === 'string'));
    const app = createApp({ ...vars, BASE_URL: vars.BASE_URL || origin }, {
      pages: { 'privacy.html': privacy, 'terms.html': terms },
      staticFiles: false,
    });
    port = nextPort++;
    app.listen(port);
    ports.set(origin, port);
  }
  return port;
}

export default {
  async fetch(request, env) {
    const origin = new URL(request.url).origin;
    return handleAsNodeRequest(portFor(origin, env), request);
  },
};
