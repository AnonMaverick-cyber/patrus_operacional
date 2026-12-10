import { isCancelledError, useQuery, useQueryClient, type QueryFilters } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { usePortal } from '../App';
import { useFeedback } from '../ui';
import type { Row } from './common';

export function isImportProcessing(batch: Row) {
  return batch.status === 'PROCESSING' || (
    batch.status === 'PREVIEW' && batch.auto_publish && batch.stats?.valid > 0 &&
    !batch.stats.invalid && !batch.stats.conflicts && !batch.stats.publishError && !batch.stats.stagingExpired
  );
}

export function useImportBatch(id: string) {
  const { user } = usePortal();
  return useQuery<Row>({
    queryKey: ['ssa', user.id, user.branchId, 'imports/' + id],
    queryFn: ({ signal }) => api('/ssa/imports/' + id, { signal }),
    retry: false,
    refetchInterval: query => !query.state.data || isImportProcessing(query.state.data) ? 2000 : false,
  });
}

export function useImportFeedback() {
  const { user: { id, branchId } } = usePortal();
  const client = useQueryClient();
  const { toast } = useFeedback();

  return useCallback(async (matchesPath?: (path: string) => boolean) => {
    const filters: QueryFilters = {
      queryKey: ['ssa', id, branchId],
      predicate: matchesPath && (query => matchesPath(String(query.queryKey[3]))),
    };
    try {
      await client.invalidateQueries(filters, { throwOnError: true }).catch(error => {
        if (!isCancelledError(error)) throw error;
        return client.refetchQueries({ ...filters, type: 'active' }, { cancelRefetch: false, throwOnError: true });
      });
      toast('Banco de dados atualizado. Os dados importados já estão disponíveis no portal.');
    } catch {
      toast('A importação foi salva. Falha ao atualizar a tela. Atualize a página para consultar os novos dados.', true);
    }
  }, [branchId, client, id, toast]);
}

const ImportPublicationContext = createContext<(id: string) => void>(() => {});
export const useTrackImport = () => useContext(ImportPublicationContext);

function PendingImport({ id, onSettled }: { id: string; onSettled: (id: string) => void }) {
  const { data } = useImportBatch(id);
  const notify = useImportFeedback();
  const settled = useRef(false);

  useEffect(() => {
    if (!data || isImportProcessing(data) || settled.current) return;
    settled.current = true;
    onSettled(id);
    if (data.status === 'PUBLISHED') void notify();
  }, [data, id, notify, onSettled]);

  return null;
}

export function ImportPublicationProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<string[]>([]);
  const track = useCallback((id: string) => {
    setPending(current => current.includes(id) ? current : [...current, id]);
  }, []);
  const settle = useCallback((id: string) => {
    setPending(current => current.filter(item => item !== id));
  }, []);

  return <ImportPublicationContext.Provider value={track}>
    {children}
    {pending.map(id => <PendingImport key={id} id={id} onSettled={settle}/>)}
  </ImportPublicationContext.Provider>;
}
