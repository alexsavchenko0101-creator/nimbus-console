import net from 'node:net';
import tls from 'node:tls';

const [route, proxyHost, proxyPortText, targetHost, targetPortText] = process.argv.slice(2);
const proxyPort = Number(proxyPortText);
const targetPort = Number(targetPortText);
const username = process.env.CLAUDE_REMOTE_PROXY_USERNAME || '';
const password = process.env.CLAUDE_REMOTE_PROXY_PASSWORD || '';

if (!['socks5', 'http', 'https'].includes(route) || !proxyHost || !targetHost || !Number.isInteger(proxyPort) || !Number.isInteger(targetPort)) {
  process.stderr.write('proxy-connector: invalid proxy arguments\n');
  process.exit(2);
}

const socket = route === 'https'
  ? tls.connect({ host: proxyHost, port: proxyPort, ...(net.isIP(proxyHost) ? {} : { servername: proxyHost }) })
  : net.connect(proxyPort, proxyHost);
let buffered = Buffer.alloc(0);
let pendingRead = null;
let relaying = false;
let ended = false;

function consumePending() {
  if (!pendingRead || buffered.length < pendingRead.size) return;
  const { size, resolve } = pendingRead;
  pendingRead = null;
  const result = buffered.subarray(0, size);
  buffered = buffered.subarray(size);
  resolve(result);
}
function readExact(size) {
  if (buffered.length >= size) {
    const result = buffered.subarray(0, size);
    buffered = buffered.subarray(size);
    return Promise.resolve(result);
  }
  return new Promise((resolve, reject) => {
    if (pendingRead) return reject(new Error('overlapping proxy reads'));
    pendingRead = { size, resolve, reject };
  });
}
function readHeader() {
  return new Promise(async (resolve, reject) => {
    const collected = [];
    try {
      while (collected.length < 32768) {
        const byte = await readExact(1);
        collected.push(byte[0]);
        const n = collected.length;
        if (n >= 4 && collected[n - 4] === 13 && collected[n - 3] === 10 && collected[n - 2] === 13 && collected[n - 1] === 10) {
          return resolve(Buffer.from(collected).toString('latin1'));
        }
      }
      reject(new Error('proxy response headers too large'));
    } catch (error) { reject(error); }
  });
}
function writeSocket(data) {
  return new Promise((resolve, reject) => socket.write(data, error => error ? reject(error) : resolve()));
}
function socketFailure(error) {
  if (pendingRead) {
    pendingRead.reject(error);
    pendingRead = null;
  }
  if (!relaying && !ended) {
    ended = true;
    process.stderr.write(`proxy-connector: ${error.message}\n`);
    process.exitCode = 1;
    socket.destroy();
    process.exit(1);
  }
}
socket.on('data', chunk => {
  if (relaying) {
    if (!process.stdout.write(chunk)) socket.pause();
    return;
  }
  buffered = Buffer.concat([buffered, chunk]);
  consumePending();
});
socket.on('error', socketFailure);
socket.on('close', () => {
  if (pendingRead) {
    pendingRead.reject(new Error('proxy closed the connection'));
    pendingRead = null;
  }
  if (!ended) process.exit(process.exitCode || 0);
});
process.stdout.on('drain', () => socket.resume());

async function connectSocks5() {
  const userBytes = Buffer.from(username);
  const passBytes = Buffer.from(password);
  if (!userBytes.length || userBytes.length > 255 || !passBytes.length || passBytes.length > 255) throw new Error('SOCKS5 username and password must each be 1–255 bytes');
  await writeSocket(Buffer.from([5, 1, 2]));
  const greeting = await readExact(2);
  if (greeting[0] !== 5 || greeting[1] !== 2) throw new Error('SOCKS5 proxy did not accept username/password authentication');
  await writeSocket(Buffer.concat([Buffer.from([1, userBytes.length]), userBytes, Buffer.from([passBytes.length]), passBytes]));
  const auth = await readExact(2);
  if (auth[0] !== 1 || auth[1] !== 0) throw new Error('SOCKS5 proxy rejected authentication');

  const family = net.isIP(targetHost);
  if (family === 6) throw new Error('IPv6 targets are not supported by the authenticated SOCKS helper yet');
  let address;
  let atyp;
  if (family === 4) {
    atyp = 1;
    address = Buffer.from(targetHost.split('.').map(Number));
  } else {
    const domain = Buffer.from(targetHost);
    if (!domain.length || domain.length > 255) throw new Error('Invalid target hostname');
    atyp = 3;
    address = Buffer.concat([Buffer.from([domain.length]), domain]);
  }
  const port = Buffer.from([targetPort >> 8, targetPort & 255]);
  await writeSocket(Buffer.concat([Buffer.from([5, 1, 0, atyp]), address, port]));
  const response = await readExact(4);
  if (response[0] !== 5 || response[1] !== 0) throw new Error(`SOCKS5 connect failed with reply ${response[1]}`);
  const addressLength = response[3] === 1 ? 4 : response[3] === 4 ? 16 : response[3] === 3 ? (await readExact(1))[0] : -1;
  if (addressLength < 0) throw new Error('SOCKS5 proxy returned an invalid address type');
  await readExact(addressLength + 2);
}

async function connectHttp() {
  const userBytes = Buffer.from(username);
  const passBytes = Buffer.from(password);
  const authority = net.isIP(targetHost) === 6 ? `[${targetHost}]:${targetPort}` : `${targetHost}:${targetPort}`;
  const authHeader = username ? `Proxy-Authorization: Basic ${Buffer.concat([userBytes, Buffer.from(':'), passBytes]).toString('base64')}\r\n` : '';
  const request = `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n${authHeader}Proxy-Connection: Keep-Alive\r\n\r\n`;
  await writeSocket(request);
  const headers = await readHeader();
  const status = Number(headers.match(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/i)?.[1]);
  if (status !== 200) throw new Error(`HTTP proxy refused CONNECT with status ${status || 'unknown'}`);
}

async function main() {
  await new Promise((resolve, reject) => {
    socket.once(route === 'https' ? 'secureConnect' : 'connect', resolve);
    socket.once('error', reject);
  });
  if (route === 'socks5') await connectSocks5();
  else await connectHttp();
  relaying = true;
  if (buffered.length) {
    const leftover = buffered;
    buffered = Buffer.alloc(0);
    process.stdout.write(leftover);
  }
  process.stdin.pipe(socket);
  process.stdin.on('end', () => socket.end());
}

main().catch(error => socketFailure(error));
