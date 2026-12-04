import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerStatic } from './static.js';

describe('static asset cache policy', () => {
  let app: FastifyInstance;
  let webDir: string;

  beforeEach(async () => {
    webDir = mkdtempSync(join(tmpdir(), 'wfd-static-'));
    mkdirSync(join(webDir, 'assets'));
    writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(join(webDir, 'manifest.webmanifest'), '{"name":"test"}');
    writeFileSync(join(webDir, 'sw.js'), 'self.addEventListener("fetch", () => {});');
    writeFileSync(join(webDir, 'registerSW.js'), '/* register */');
    writeFileSync(join(webDir, 'assets', 'app-a1b2c3d4.js'), 'console.log("app")');
    writeFileSync(join(webDir, 'assets', 'vendor.js'), 'console.log("vendor")');
    app = Fastify({ logger: false });
    await registerStatic(app, webDir);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    rmSync(webDir, { recursive: true, force: true });
  });

  it('only gives immutable caching to an existing content-hashed asset', async () => {
    const response = await app.inject({ method: 'GET', url: '/assets/app-a1b2c3d4.js' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const unhashed = await app.inject({ method: 'GET', url: '/assets/vendor.js' });
    expect(unhashed.headers['cache-control']).toBe('no-cache');
  });

  it.each(['/index.html', '/manifest.webmanifest', '/sw.js', '/registerSW.js'])(
    'revalidates %s',
    async (url) => {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-cache');
    },
  );

  it('does not treat a hash-shaped SPA fallback or unknown API as an asset', async () => {
    const missingAsset = await app.inject({ method: 'GET', url: '/assets/missing-a1b2c3d4.js' });
    expect(missingAsset.statusCode).toBe(200);
    expect(missingAsset.headers['content-type']).toContain('text/html');
    expect(missingAsset.headers['cache-control']).toBe('no-cache');

    const missingApi = await app.inject({ method: 'GET', url: '/api/missing' });
    expect(missingApi.statusCode).toBe(404);
    expect(missingApi.headers['content-type']).toContain('application/json');
    expect(missingApi.headers['cache-control']).toBeUndefined();
  });
  it('revalidates conditional hashed requests and keeps POST/error/API fallbacks out of immutable HTML', async () => {
    const asset = await app.inject({ method: 'GET', url: '/assets/app-a1b2c3d4.js' });
    const conditional = await app.inject({ method: 'GET', url: '/assets/app-a1b2c3d4.js', headers: { 'if-none-match': String(asset.headers.etag) } });
    expect(conditional.statusCode).toBe(304);
    expect(conditional.headers['cache-control']).toContain('immutable');
    for (const url of ['/api', '/api/missing']) {
      const api = await app.inject({ method: 'GET', url });
      expect(api.statusCode).toBe(404);
      expect(api.headers['content-type']).toContain('application/json');
      expect(api.headers['cache-control']).toBeUndefined();
    }
    const post = await app.inject({ method: 'POST', url: '/assets/missing-a1b2c3d4.js' });
    expect(post.statusCode).toBe(404);
    expect(post.headers['cache-control']).toBe('no-cache');
    const head = await app.inject({ method: 'HEAD', url: '/sw.js' });
    expect(head.statusCode).toBe(200);
    expect(head.headers['cache-control']).toBe('no-cache');
  });

});
