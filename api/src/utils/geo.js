import { createRequire } from 'node:module';
import net from 'node:net';

/**
 * Rough location from an IP address, looked up offline (geoip-lite's bundled
 * GeoLite data): no IP ever leaves this server. Mobile networks share public
 * IPs across a whole country, so for most Lao users this gives the country
 * only (no city); it does show users abroad (roaming, VPN).
 */
const require = createRequire(import.meta.url);
let geoip = null;
try {
  geoip = require('geoip-lite');
} catch {
  geoip = null; // package not installed: locations are simply unknown
}

const COUNTRY = new Intl.DisplayNames(['en'], { type: 'region' });
const cache = new Map();

/** "::ffff:1.2.3.4" → "1.2.3.4"; the first address of "1.2.3.4, 5.6.7.8". */
export function cleanIp(ip) {
  const first = String(ip ?? '')
    .split(',')[0]
    .trim();
  return first.startsWith('::ffff:') ? first.slice(7) : first;
}

/** 10.x, 172.16–31.x, 192.168.x, 100.64/10 (carrier NAT), loopback, link-local, IPv6 private. */
export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    return l === '::1' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
  }
  return false;
}

/**
 * { ip, private, country, countryName, region, city, lat, lon, timezone,
 *   radiusKm, label } or null when there is no IP.
 */
export function geoOf(rawIp) {
  const ip = cleanIp(rawIp);
  if (!ip || !net.isIP(ip)) return null;
  if (cache.has(ip)) return cache.get(ip);

  let out;
  if (isPrivateIp(ip)) {
    out = { ip, private: true, label: 'Private network (internal / proxy address)' };
  } else {
    const g = geoip?.lookup(ip);
    if (!g) {
      out = { ip, private: false, label: geoip ? 'Unknown location' : 'Location lookup not installed' };
    } else {
      let countryName = g.country;
      try {
        countryName = COUNTRY.of(g.country) || g.country;
      } catch {
        // keep the code
      }
      const place = [g.city, g.region && g.region !== g.city ? g.region : null].filter(Boolean).join(', ');
      out = {
        ip,
        private: false,
        country: g.country,
        countryName,
        region: g.region || null,
        city: g.city || null,
        lat: g.ll?.[0] ?? null,
        lon: g.ll?.[1] ?? null,
        timezone: g.timezone || null,
        radiusKm: g.area || null,
        label: place ? `${place}, ${countryName}` : `${countryName} (country only)`,
      };
    }
  }
  if (cache.size > 5000) cache.clear();
  cache.set(ip, out);
  return out;
}
