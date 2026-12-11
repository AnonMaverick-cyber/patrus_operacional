import os from 'node:os';
import net from 'node:net';
import dgram from 'node:dgram';

export async function networkConfig(findFreePort = true) {
  let port = Number(process.env.APP_PORT || 3000);
  let host = process.env.APP_HOST || 'auto';
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('APP_PORT deve ser uma porta válida.');
  const tls = Boolean(process.env.TLS_CERT_PATH && process.env.TLS_KEY_PATH);
  const privateAddress = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  // An explicit private development origin opts this installation into LAN HTTP.
  const localHttp = process.env.APP_ENV === 'development' &&
    process.env.CLOUDFLARE_QUICK_TUNNEL !== 'true' && !Number(process.env.APP_TRUST_PROXY || 0) &&
    net.isIPv4(host) && privateAddress.test(host) && process.env.APP_URL === `http://${host}:${port}`;
  if (!tls && !localHttp) host = '127.0.0.1';
  const automatic = host === 'auto';
  const protocol = tls ? 'https' : 'http';
  const listenOnAll = ['0.0.0.0', '::'].includes(host);
  const virtualInterface = /virtual|vethernet|hyper-v|wsl|loopback|docker|vmware|vbox|tunnel/i;
  const adapters = Object.entries(os.networkInterfaces());
  const lanAdapters = adapters.filter(([name]) => !virtualInterface.test(name));
  let lanIPs = listenOnAll || automatic
    ? [...new Set(lanAdapters.flatMap(([, addresses]) => (addresses || [])
        .filter(({ address, family, internal }) => family === 'IPv4' && !internal && privateAddress.test(address))
        .map(({ address }) => address)))]
    : [];
  if (automatic) {
    // Ask the routing table for the preferred interface without sending a packet.
    const preferred=await new Promise(resolve=>{
      const socket=dgram.createSocket('udp4');
      socket.once('error',()=>{socket.close();resolve(null);});
      socket.connect(9,'192.0.2.1',()=>{const address=socket.address().address;socket.close();resolve(address);});
    });
    host=lanIPs.includes(preferred)?preferred:(lanIPs[0]||'127.0.0.1');
    lanIPs=lanIPs.includes(host)?[host]:[];
    if(findFreePort && !process.env.APP_URL?.trim()){
      for(const last=Math.min(port+30,65535);;port++){
        const free=await new Promise((resolve,reject)=>{
          const probe=net.createServer();
          probe.once('error',e=>e.code==='EADDRINUSE'?resolve(false):reject(e));
          probe.listen({host,port,exclusive:true},()=>probe.close(()=>resolve(true)));
        });
        if(free)break;
        if(port===last)throw new Error('Nenhuma porta disponível na faixa configurada.');
      }
    }
  }
  const origin = (name) => `${protocol}://${name.includes(':') && !name.startsWith('[') ? '[' + name + ']' : name}:${port}`;
  const networkOrigins = lanIPs.map(origin);
  const configuredUrl = process.env.APP_URL?.trim();
  if (process.env.APP_ENV === 'production' && !configuredUrl?.startsWith('https://'))
    throw new Error('Produção exige APP_URL com o endereço HTTPS definitivo.');
  const url = configuredUrl || networkOrigins[0] || origin(listenOnAll ? 'localhost' : host);
  const extraOrigins = (process.env.APP_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  const allowedOrigins = [url, origin('localhost'), origin('127.0.0.1'), ...networkOrigins, ...extraOrigins];
  return { port, host, url, allowedOrigins, networkOrigins };
}
