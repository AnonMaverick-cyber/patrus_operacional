import { useQuery } from '@tanstack/react-query';
import { api, save } from './api';
import { usePortal } from './App';
import { Select, useFeedback } from './ui';
export function ContextSwitcher() {
  const { user } = usePortal(),
    { toast } = useFeedback();
  const { data: branches = [] } = useQuery({
    queryKey: ['authorized-branches'],
    queryFn: () => api('/account/branches'),
  });
  if (branches.length < 2) return null;
  return (
    <div className="context-switcher">
      <Select
        aria-label="Filial operacional"
        value={user.branchId}
        onChange={async (e) => {
          try {
            await save('/account/branch', { branchId: e.target.value });
            window.location.reload();
          } catch (error: any) {
            toast(error.message, true);
          }
        }}
      >
        {branches.map((b: any) => (
          <option value={b.id} key={b.id}>
            {b.code} · {b.name}
          </option>
        ))}
      </Select>
    </div>
  );
}
