import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { realpathSync, statSync } from 'node:fs';
import { config } from './config';
import { ensure } from './validation';

const execute = promisify(execFile);
export const collectionTimeout = config.apisulTimeoutMs;
export function isApisulSsa(destination: string) {
  return /^(?:SSA|SALVADOR(?:\s*[-–—]\s*SSA)?)$/i.test(destination.trim());
}

export function apisulDistanceScope(distance: unknown, destination: string, scope: unknown, verifiedLogistics: boolean) {
  if (scope === 'destination' || scope === 'next_stop') return scope;
  // The validated Visão Logística grid calls this column "Dist. Últ. Entrega".
  return verifiedLogistics && isApisulSsa(destination) && typeof distance === 'number'
    && Number.isFinite(distance) && distance >= 0 ? 'destination' : 'unknown';
}

export function apisulEtaScope(eta: unknown, destination: string, scope: unknown, verifiedLogistics: boolean) {
  if (scope === 'destination' || scope === 'next_stop') return scope;
  // Visão Logística validates the header "Prev. Cheg. Últ. Ponto" and the destination group.
  return verifiedLogistics && typeof eta === 'string' && Number.isFinite(Date.parse(eta))
    && isApisulSsa(destination) ? 'destination' : 'unknown';
}

export function isVerifiedLogisticsRun(source: string, message: string | null) {
  return source === 'APISUL' && /^\d+ viagens na Bahia em \d+ página\(s\)\. \d+ com destino SSA(?:\.|$)/.test(message || '');
}

function readablePath(value: string | undefined, kind: 'file' | 'directory') {
  if (!value) return undefined;
  const resolved = path.resolve(config.root, value);
  try {
    const stat = statSync(resolved);
    if (kind === 'file' ? stat.isFile() : stat.isDirectory()) return resolved;
  } catch {
    // A fonte é opcional e pode estar indisponível nesta máquina.
  }
}

const browserDirectory = path.join(config.root, '.local', 'apisul-browser');
const collectorScript = path.join(config.root, 'scripts', 'collect-apisul.py');

function projectFile(value: string | undefined) {
  const resolved = readablePath(value, 'file');
  if (!resolved) return undefined;
  try {
    const relative = path.relative(realpathSync(config.root), realpathSync(resolved));
    if (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) return resolved;
  } catch {
    return undefined;
  }
}

export function apisulSources() {
  const localPython = process.platform === 'win32' ? 'runtime/python/python.exe' : '.venv/bin/python';
  const python = process.env.APISUL_TI_AUTHORIZED === 'true' && projectFile(collectorScript) &&
    readablePath(browserDirectory, 'directory') && (process.platform === 'win32'
      ? (process.env.APISUL_PYTHON_EXECUTABLE ? projectFile(process.env.APISUL_PYTHON_EXECUTABLE)
        : projectFile(localPython) || projectFile('.venv/Scripts/python.exe'))
      : (process.env.APISUL_PYTHON_EXECUTABLE ? projectFile(process.env.APISUL_PYTHON_EXECUTABLE) : readablePath(localPython, 'file')));
  return {
    collector: python || undefined,
    snapshot: projectFile(process.env.APISUL_SOURCE_DB),
  };
}
export function apisulSetupIssue(mode?: 'browser'|'corporate'|'manual') {
  if (process.env.APISUL_ENABLED === 'false') return 'Apisul desabilitado no servidor. Configure APISUL_ENABLED=true no .env e reinicie o portal.';
  const { collector, snapshot } = apisulSources();
  if (mode === 'corporate') return snapshot ? null : 'Configure APISUL_SOURCE_DB com uma captura SQLite existente dentro do projeto e reinicie o portal.';
  if (mode === 'manual' || collector || (!mode && snapshot)) return null;
  if (process.env.APISUL_TI_AUTHORIZED !== 'true') return 'O coletor requer autorização da TI. Após a autorização, configure APISUL_TI_AUTHORIZED=true no .env e reinicie o portal.';
  return 'Coletor local incompleto. Instale scripts/requirements-apisul.txt e o Chromium do Playwright no Python do coletor e confira APISUL_PYTHON_EXECUTABLE caso tenha configurado um caminho personalizado.';
}
export const apisulConfigured = () => {
  if (process.env.APISUL_ENABLED === 'false') return false;
  const { collector, snapshot } = apisulSources();
  return Boolean(collector || snapshot);
};

export async function readLiveSnapshot(python: string, credentials?:{username:string;password:string},baseUrl?:string) {
  const env: NodeJS.ProcessEnv = {
    PYTHONIOENCODING: 'utf-8', PLAYWRIGHT_BROWSERS_PATH: browserDirectory,
    APISUL_TI_AUTHORIZED: process.env.APISUL_TI_AUTHORIZED,
    APISUL_USERNAME: credentials?.username || process.env.APISUL_USERNAME,
    APISUL_PASSWORD: credentials?.password || process.env.APISUL_PASSWORD,
  };
  const privateDirectory=path.join(config.storage,'apisul');
  await mkdir(privateDirectory,{recursive:true,mode:0o700});
  env.APISUL_FLEET_QUEUE_FILE=path.join(privateDirectory,'fleet-queue.json');
  const url = baseUrl || process.env.APISUL_BASE_URL;
  if(url){const u=new URL(url);ensure(u.protocol==='https:'&&u.hostname==='novoapisullog.apisul.com.br'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&['/','/VisaoLogistica'].includes(u.pathname),'Ambiente Apisul não autorizado.');env.APISUL_BASE_URL=url;}
  for (const key of ['PATH','SystemRoot','COMSPEC','TEMP','TMP','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','APISUL_FLEET_ENABLED']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  let stdout;
  try {
    ({ stdout } = await execute(python, [collectorScript], { cwd: config.root, env, windowsHide: true, timeout: collectionTimeout, maxBuffer: 32 * 1024 * 1024 }));
  } catch (error: any) {
    const codes: Record<string,string> = {config:'Configuração do coletor incompleta.', login:'Login Apisul sem confirmação.',
      changing:'A listagem mudou entre as duas leituras.', incomplete:'A listagem SSA está incompleta.'};
    throw new Error(codes[String(error.stderr || '').trim()] || 'Não foi possível concluir a leitura do site Apisul.');
  }
  const { rows, receipt, capturedAt } = JSON.parse(stdout);
  ensure(Array.isArray(rows) && rows.length <= 10000 && receipt?.ssa_group === rows.length
    && receipt.ssa_points === rows.length && Number.isInteger(receipt.pages) && receipt.pages >= 1
    && Number.isInteger(receipt.source_total) && receipt.source_total >= rows.length,
    'A contagem da captura Apisul diverge da consulta.');
  const version = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  return { version, capturedAt: new Date(capturedAt), message: `${receipt.source_total} viagens na Bahia em ${receipt.pages} página(s). ${rows.length} com destino SSA.${receipt.fleet?` GPS por placa: ${receipt.fleet.tripsWithGps}/${rows.length} viagens; ${receipt.fleet.failed} consulta(s) sem posição válida.`:''}`,
    rows: rows.map((r:any) => ({trip:r.trip, destination:r.destination_group, origin:r.origin, tractor:r.horse,
      trailer:r.trailer, driver:r.driver, location:r.location, progress:r.progress, distanceKm:r.distance_km,
      departedAt:r.started_at, nextStop:r.point, eta:r.eta,observedAt:r.observedAt,
      latitude:r.latitude,longitude:r.longitude,gpsPlate:r.gpsPlate,gpsSource:r.gpsSource,gpsStatus:r.gpsStatus,gpsCheckedAt:r.gpsCheckedAt,
      etaScope:apisulEtaScope(r.eta,r.destination_group,r.eta_scope,true),
      distanceScope:apisulDistanceScope(r.distance_km,r.destination_group,r.distance_scope,true)})) };
}
