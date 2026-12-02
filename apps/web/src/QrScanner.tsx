import { useEffect, useRef, useState } from 'react';
import { Camera, Upload, StopCircle } from 'lucide-react';
import { Button, Field, useFeedback } from './ui';
import type { IScannerControls } from '@zxing/browser';
export function QrScanner({ onRead }: { onRead: (id: string) => void }) {
  const video = useRef<HTMLVideoElement>(null),
    controls = useRef<IScannerControls | null>(null),
    mounted = useRef(false),
    handled = useRef(false);
  const [active, setActive] = useState(false),
    [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  const read = (text: string) => {
    if (handled.current) return;
    let id = text;
    try {
      const url = new URL(text);
      if (url.pathname !== '/jacks') throw new Error();
      id = url.searchParams.get('equipment') || '';
    } catch {}
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) {
      toast('Este QR Code não identifica uma paleteira do portal.', true);
      return;
    }
    handled.current = true;
    controls.current?.stop();
    onRead(id);
  };
  useEffect(
    () => {
      mounted.current = true;
      return () => {
        mounted.current = false;
        controls.current?.stop();
      };
    },
    [],
  );
  return (
    <>
      <p className="muted">
        A leitura é processada no próprio navegador. O cadastro só é aberto após verificar sua
        autenticação e filial.
      </p>
      <video ref={video} className="qr-video" muted playsInline hidden={!active} />
      <div className="button-row">
        <Button
          busy={busy}
          onClick={async () => {
            if (!navigator.mediaDevices?.getUserMedia) {
              toast(
                'Para usar a câmera neste navegador, acesse por HTTPS ou selecione uma foto do QR Code.',
              );
              return;
            }
            setBusy(true);
            try {
              const { BrowserQRCodeReader } = await import('@zxing/browser');
              const element = video.current;
              if (!element || !mounted.current) return;
              setActive(true);
              const camera = await new BrowserQRCodeReader().decodeFromVideoDevice(
                undefined,
                element,
                (result) => {
                  if (result && mounted.current) read(result.getText());
                },
              );
              if (mounted.current && !handled.current) controls.current = camera;
              else camera.stop();
            } catch {
              if (!mounted.current) return;
              toast(
                'Não foi possível abrir a câmera. Confira a permissão do navegador ou use uma foto.',
                true,
              );
              setActive(false);
            } finally {
              if (mounted.current) setBusy(false);
            }
          }}
        >
          <Camera size={17} />
          Ativar câmera
        </Button>
        {active && (
          <Button
            variant="secondary"
            onClick={() => {
              controls.current?.stop();
              setActive(false);
            }}
          >
            <StopCircle size={17} />
            Parar câmera
          </Button>
        )}
      </div>
      <Field label="Ou selecione uma foto do QR Code">
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setBusy(true);
            const url = URL.createObjectURL(file);
            try {
              const [{ BrowserQRCodeReader }, { DecodeHintType }] = await Promise.all([
                import('@zxing/browser'), import('@zxing/library'),
              ]);
              const image = new Image();
              image.src = url;
              await image.decode();
              let result;
              try {
                result = await new BrowserQRCodeReader().decodeFromImageElement(image);
              } catch {
                // A clean exported QR can lack photographic alignment features.
                // Retry the pure-code detector after the regular photo detector.
                result = await new BrowserQRCodeReader(new Map([[DecodeHintType.PURE_BARCODE, true]]))
                  .decodeFromImageElement(image);
              }
              read(result.getText());
            } catch {
              toast('QR Code não localizado. Use uma foto nítida do código completo.', true);
            } finally {
              URL.revokeObjectURL(url);
              setBusy(false);
            }
          }}
        />
      </Field>
    </>
  );
}
