import { apisulSources } from '../apisul-source';

type Options = { enabled?: boolean; mode?: 'browser' | 'corporate' | 'manual' };
type Capture = { capturedAt: Date | null; createdAt: Date };
type Attempt = { status: string; createdAt: Date };

const stateLabels = {
  disabled: 'Apisul desativado',
  not_configured: 'Apisul indisponível nesta instalação',
  failed: 'Apisul indisponível',
  waiting: 'Apisul aguardando primeira captura',
  stale: 'Apisul com dados desatualizados',
  healthy: 'Apisul atualizado',
};

export function apisulAvailability(
  options: Options,
  capture: Capture | null,
  attempt: Attempt | null,
  minutes: number,
) {
  const { collector, snapshot } = apisulSources();
  const disabled = process.env.APISUL_ENABLED === 'false' || options.enabled === false || options.mode === 'manual';
  const configured = Boolean(options.mode === 'corporate' ? snapshot : options.mode === 'browser' ? collector : collector || snapshot);
  const failed = attempt?.status === 'FAILED' && (!capture || attempt.createdAt > capture.createdAt);
  const recent = !!capture?.capturedAt && Date.now() - +capture.capturedAt <= minutes * 3 * 60000;
  let state: 'disabled' | 'not_configured' | 'failed' | 'waiting' | 'stale' | 'healthy';
  if (disabled) state = 'disabled';
  else if (!configured) state = 'not_configured';
  else if (failed) state = 'failed';
  else if (!capture?.capturedAt) state = 'waiting';
  else state = recent && attempt?.status !== 'STALE' ? 'healthy' : 'stale';
  return { state, label: stateLabels[state], enabled: !disabled && configured, stale: state !== 'healthy' };
}
