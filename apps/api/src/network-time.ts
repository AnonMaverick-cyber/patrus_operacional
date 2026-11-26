import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { performance } from 'node:perf_hooks';

const ntpEpoch = 2_208_988_800;
const fractionScale = 2 ** 32;
const refreshMs = 60_000;
const retryMs = 15_000;
type Sample = { utcMs: number; receivedAt: number; source: string };

function timestamp(packet: Buffer, offset: number) {
  const seconds = (packet.readUInt32BE(offset) - ntpEpoch) >>> 0;
  return (seconds + packet.readUInt32BE(offset + 4) / fractionScale) * 1000;
}

function queryNtp(host: string, source: string): Promise<Sample> {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4');
    const request = Buffer.alloc(48);
    request[0] = 0x23;
    request.writeUInt32BE((Math.floor(Date.now() / 1000) + ntpEpoch) >>> 0, 40);
    randomBytes(4).copy(request, 44);
    let sentAt = 0;
    let settled = false;
    const finish = (sample?: Sample) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.close();
      if (sample) resolve(sample);
      else reject(new Error(`Sem resposta NTP válida de ${host}`));
    };
    const timeout = setTimeout(finish, 1500);
    socket.on('error', () => finish());
    socket.once('message', (packet) => {
      const receivedAt = performance.now();
      if (packet.length < 48 || (packet[0] >> 6) === 3 || (packet[0] & 7) !== 4 ||
          packet[1] < 1 || packet[1] > 15 || !packet.subarray(24, 32).equals(request.subarray(40)) ||
          packet.readBigUInt64BE(32) === 0n || packet.readBigUInt64BE(40) === 0n) return finish();
      const transmitted = timestamp(packet, 40);
      const processingMs = transmitted - timestamp(packet, 32);
      if (processingMs < 0 || processingMs > receivedAt - sentAt) return finish();
      const roundTripMs = receivedAt - sentAt - processingMs;
      finish({ utcMs: transmitted + roundTripMs / 2, receivedAt, source });
    });
    socket.connect(123, host, () => {
      sentAt = performance.now();
      socket.send(request, (error) => { if (error) finish(); });
    });
  });
}

let sample: Sample | undefined;
let pending: Promise<void> | undefined;
let nextAttemptAt = 0;

export async function networkTime() {
  if ((!sample || performance.now() - sample.receivedAt >= refreshMs) && performance.now() >= nextAttemptAt) {
    pending ??= queryNtp('a.ntp.br', 'NTP.br')
      .catch(() => Promise.any([queryNtp('b.ntp.br', 'NTP.br'), queryNtp('time.cloudflare.com', 'Cloudflare')]))
      .then((fresh) => { sample = fresh; })
      .catch(() => {
        nextAttemptAt = performance.now() + retryMs;
      })
      .finally(() => { pending = undefined; });
    await pending;
  }
  if (!sample) return null;
  const ageMs = performance.now() - sample.receivedAt;
  return { utcMs: Math.round(sample.utcMs + ageMs), ageMs, source: sample.source };
}
