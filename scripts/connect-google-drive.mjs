/**
 * Connects the Google account that stores the transfers (npm run drive:connect).
 * Needs GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET in .env.local, from
 * an OAuth client of type "Desktop app". Opens a local callback, asks for the
 * `drive.file` scope only (files this app creates) and writes
 * GOOGLE_DRIVE_REFRESH_TOKEN into .env.local. The token is never printed.
 */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

import { config } from 'dotenv';

const ENV_FILE = '.env.local';
config({ path: ENV_FILE, quiet: true });

const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
if (!clientId || !clientSecret) {
  console.error(`Önce ${ENV_FILE} dosyasına GOOGLE_DRIVE_CLIENT_ID ve GOOGLE_DRIVE_CLIENT_SECRET ekleyin.`);
  process.exit(1);
}

const state = randomBytes(16).toString('hex');
const verifier = randomBytes(32).toString('base64url');

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const code = url.searchParams.get('code');
  if (!code && !url.searchParams.has('error')) return res.writeHead(404).end();
  const finish = (message, failed) => {
    res.writeHead(failed ? 400 : 200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
    console.log(message);
    server.close();
    process.exitCode = failed ? 1 : 0;
  };
  if (!code || url.searchParams.get('state') !== state) return finish('Bağlantı onaylanmadı.', true);

  const token = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
  }).then((r) => r.json());
  if (!token.refresh_token) return finish(`Google yenileme anahtarı vermedi (${token.error ?? 'bilinmeyen'}).`, true);

  const line = `GOOGLE_DRIVE_REFRESH_TOKEN=${token.refresh_token}`;
  const env = readFileSync(ENV_FILE, 'utf8');
  const existing = /^GOOGLE_DRIVE_REFRESH_TOKEN=.*$/m;
  writeFileSync(ENV_FILE, existing.test(env) ? env.replace(existing, () => line) : `${env.replace(/\n*$/, '\n')}${line}\n`);
  finish(`Google Drive bağlandı. Anahtar ${ENV_FILE} dosyasına yazıldı; bu pencereyi kapatabilirsiniz.`, false);
});

const redirectUri = () => `http://127.0.0.1:${server.address().port}`;

server.listen(0, '127.0.0.1', () => {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file',
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  console.log(`Dosyaların duracağı Google hesabıyla bu adresi açın:\n\nhttps://accounts.google.com/o/oauth2/v2/auth?${params}\n`);
});
