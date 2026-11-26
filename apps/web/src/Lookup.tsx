import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Loader2 } from 'lucide-react';
import { api, query } from './api';
export function Lookup({
  type,
  value,
  onChange,
  label,
  required = false,
  initialLabel = '',
}: {
  type: string;
  value: string;
  onChange: (id: string) => void;
  label: string;
  required?: boolean;
  initialLabel?: string;
}) {
  const [text, setText] = useState(initialLabel),
    [search, setSearch] = useState(''),
    [open, setOpen] = useState(false),
    [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text), 200);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, isFetching } = useQuery({
    queryKey: ['lookup', type, search],
    queryFn: () => api(`/list/${type}?${query({ q: search, limit: 20, active: 'true' })}`),
    enabled: open,
  });
  const rows = data?.rows || [];
  const name = (r: any) =>
    type === 'vehicles'
      ? `${r.plate} · ${r.type}`
      : type === 'branches'
        ? `${r.code} — ${r.name}`
        : type === 'jacks'
          ? `${r.code} · ${r.location}`
          : r.name + (r.registration ? ' · ' + r.registration : '');
  const choose = (r: any) => {
    setText(name(r));
    onChange(r.id);
    setOpen(false);
  };
  useEffect(() => {
    const listener = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', listener);
    return () => document.removeEventListener('mousedown', listener);
  }, []);
  return (
    <div ref={root} className="lookup">
      <div className="lookup-input">
        <input
          aria-label={label}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={`lookup-${type}`}
          required={required}
          value={text}
          placeholder="Digite para pesquisar..."
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            onChange('');
            setOpen(true);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setIndex((i) => Math.min(i + 1, rows.length - 1));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            }
            if (e.key === 'Enter' && open && rows[index]) {
              e.preventDefault();
              choose(rows[index]);
            }
            if (e.key === 'Escape') setOpen(false);
          }}
        />
        {isFetching ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
      </div>
      {open && (
        <div role="listbox" id={`lookup-${type}`} className="lookup-options">
          {rows.map((r: any, i: number) => (
            <button
              key={r.id}
              type="button"
              role="option"
              aria-selected={value === r.id}
              className={i === index ? 'focused' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(r)}
            >
              {name(r)}
            </button>
          ))}
          {!isFetching && !rows.length && <span>Nenhum cadastro encontrado.</span>}
        </div>
      )}
    </div>
  );
}
