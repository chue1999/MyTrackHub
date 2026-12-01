import https from 'node:https';
import http from 'node:http';
import { URL } from 'node:url';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';

/**
 * SPNV (TPLUS provisioning) client, used by the CCare Vas Service "Package" card.
 * The server is internal with a self-signed certificate, so TLS checks are off
 * for it only (as the original PHP did).
 */

/** "101 (5,000k/5G/5Days)" → "101"; "Free 5G/3Day" → null (no code). */
export function packageCodeOf(option) {
  const m = String(option || '').match(/^\s*(\d{1,6})\b/);
  return m ? m[1] : null;
}

/** "020 5555 1234" / "+8562055551234" → "2055551234". */
export const spnvMsisdn = (raw) =>
  String(raw || '')
    .replace(/\D/g, '')
    .replace(/^856/, '')
    .replace(/^0+/, '');

function post(urlText, payload, headers) {
  const url = new URL(urlText);
  const lib = url.protocol === 'https:' ? https : http;
  const body = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'POST',
        rejectUnauthorized: false, // internal server, self-signed cert
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers },
        timeout: 30000,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let parsed = data;
          try {
            parsed = JSON.parse(data);
          } catch {
            // keep the raw text
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('SPNV timed out')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

/** Reads a field whatever its case: ResultCode / resultCode / resultcode. */
const pick = (obj, ...names) => {
  if (!obj || typeof obj !== 'object') return undefined;
  const lower = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v]));
  for (const n of names) if (lower[n] !== undefined && lower[n] !== null) return lower[n];
  return undefined;
};

/**
 * Adds a package to a number. Returns { ok, transactionId, status, code, message, response }.
 * Throws only when SPNV cannot be reached.
 */
export async function addPackage(msisdn, packageCode) {
  const gw = config.spnv;
  const transactionId = `TPLUS${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}`;
  const payload = {
    TransactionId: transactionId,
    OrderDesc: gw.orderDesc,
    Chanel: gw.channel, // spelled like this by the SPNV API
    Msisdn: msisdn,
    PackageCode: packageCode,
    RefillStopTime: gw.refillStopTime,
  };
  const r = await post(gw.addPackageUrl, payload, gw.apiKey ? { apikey: gw.apiKey } : {});
  const code = pick(r.body, 'resultcode', 'code', 'errorcode', 'status');
  const message =
    pick(r.body, 'resultdesc', 'resultdescription', 'message', 'description', 'errordesc') ??
    (typeof r.body === 'string' ? r.body.slice(0, 300) : '');
  // Success: HTTP 2xx and, when SPNV sends a result code, 0 / 200 / "success".
  const codeOk = code === undefined || ['0', '00', '200', 'success', 'ok'].includes(String(code).toLowerCase());
  const ok = r.status >= 200 && r.status < 300 && codeOk;
  logger.info({ transactionId, msisdn, packageCode, status: r.status, ok, response: r.body }, 'SPNV AddPackage');
  return { ok, transactionId, status: r.status, code: code ?? null, message: String(message || ''), response: r.body };
}
