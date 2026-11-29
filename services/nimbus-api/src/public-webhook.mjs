import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

function isPublicAddress(address) {
  if (isIP(address) === 4) {
    const [a, b, c, d] = address.split('.').map(Number);
    return a !== 0 && a !== 10 && a !== 127 && a < 224
      && !(a === 100 && b >= 64 && b <= 127)
      && !(a === 169 && b === 254)
      && !(a === 172 && b >= 16 && b <= 31)
      && !(a === 192 && b === 168)
      && !(a === 192 && b === 0 && (c === 0 || c === 2))
      && !(a === 192 && b === 88 && c === 99)
      && !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
      && !(a === 203 && b === 0 && c === 113);
  }
  // Only global IPv6 unicast; excludes loopback, ULA, link-local and IPv4-mapped addresses.
  if (isIP(address) === 6) {
    const first = parseInt(address.replace(/^\[/, '').split(':')[0], 16);
    return first >= 0x2000 && first <= 0x3fff;
  }
  return false;
}

export function parsePublicWebhookUrl(value) {
  if (typeof value !== 'string' || value.length < 10 || value.length > 500) throw new Error('Некорректный URL webhook.');
  let url;
  try { url = new URL(value); } catch { throw new Error('Некорректный URL webhook.'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.hash
    || (isIP(url.hostname.replace(/^\[|\]$/g, '')) && !isPublicAddress(url.hostname.replace(/^\[|\]$/g, '')))) {
    throw new Error('Webhook должен указывать на публичный HTTP(S)-адрес без учётных данных.');
  }
  return url;
}

// Resolve at connection time, then hand the validated address directly to the socket.
// Checking DNS separately before fetch would leave a DNS-rebinding window.
export function sendPublicWebhook(value, payload) {
  const url = parsePublicWebhookUrl(value);
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Nimbus-Background-Worker/1.0' },
      timeout: 10_000,
      lookup(hostname, options, callback) {
        lookup(hostname, { ...options, all: true }, (error, addresses) => {
          if (error) return callback(error);
          if (!addresses?.length || addresses.some(({ address }) => !isPublicAddress(address))) {
            return callback(new Error('Webhook адресует внутреннюю или служебную сеть.'));
          }
          const selected = addresses.find(entry => !options.family || entry.family === options.family) || addresses[0];
          callback(null, selected.address, selected.family);
        });
      }
    }, response => {
      // node:http does not follow redirects, so an attacker cannot pivot via Location.
      response.resume();
      response.on('end', () => resolve({ status: response.statusCode }));
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('Webhook timeout.')));
    request.on('error', reject);
    request.end(JSON.stringify(payload));
  });
}
