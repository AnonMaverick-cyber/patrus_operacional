import {
  createContext,
  useContext,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useState,
  useId,
  Children,
  isValidElement,
  cloneElement,
  type ReactNode,
  type ReactElement,
} from 'react';
import {
  X,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  Inbox,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import { useReactTable, getCoreRowModel, flexRender, type CellContext, type HeaderContext, type RowData, type ColumnDef, type Table } from '@tanstack/react-table';
import { labels, number } from './api';
import { useDialogFocus } from './layout/useDialogFocus';
import { useMediaQuery } from './layout/useMediaQuery';
type Feedback = { toast: (message: string, error?: boolean) => void };
const FeedbackContext = createContext<Feedback>({ toast: () => {} });
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<{ id: number; text: string; error: boolean; leaving?:boolean }[]>([]);
  const sequence=useRef(0), timers=useRef(new Map<number,ReturnType<typeof setTimeout>>());
  const dismiss=useCallback((id:number)=>{
    clearTimeout(timers.current.get(id));
    setMessages(items=>items.map(item=>item.id===id?{...item,leaving:true}:item));
    timers.current.set(id,setTimeout(()=>{
      timers.current.delete(id);
      setMessages(items=>items.filter(item=>item.id!==id));
    },190));
  },[]);
  const toast = useCallback((text: string, error = false) => {
    const id=++sequence.current;
    setMessages(items=>[...items,{id,text,error}]);
    timers.current.set(id,setTimeout(()=>dismiss(id),error?11000:6500));
  },[dismiss]);
  const value=useMemo(()=>({toast}),[toast]);
  useEffect(()=>()=>timers.current.forEach(timer=>clearTimeout(timer)),[]);
  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {messages.map((m) => (
          <div
            role={m.error ? 'alert' : 'status'}
            className={`toast ${m.error ? 'error' : ''}`}
            key={m.id}
            data-leaving={m.leaving||undefined}
          >
            {m.error ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
            <span>{m.text}</span>
            <button
              aria-label="Fechar notificação"
              type="button"
              onClick={() => dismiss(m.id)}
            >
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </FeedbackContext.Provider>
  );
}
export const useFeedback = () => useContext(FeedbackContext);
export function Button({
  children,
  variant = '',
  busy = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; busy?: boolean }) {
  return (
    <button
      {...props}
      disabled={busy || props.disabled}
      aria-busy={busy||props['aria-busy']}
      className={`button ${variant} ${props.className || ''}`}
    >
      {busy ? <Loader2 size={17} className="spin" aria-hidden="true"/> : null}
      {children}
    </button>
  );
}
export function Field({
  label,
  children,
  hint,
  error,
  className = '',
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  error?: string;
  className?: string;
}) {
  const id = useId();
  let firstControl:string|undefined;
  let required=false;
  const annotate = (nodes: ReactNode): ReactNode =>
    Children.map(nodes, (node) => {
      if (!isValidElement(node)) return node;
      const el = node as ReactElement<any>;
      if ((['input', 'select', 'textarea'].includes(String(el.type)) || el.type === Select)&&el.props.type!=='hidden'){
        const controlId=el.props.id||(!firstControl?`${id}-control`:undefined);
        firstControl||=controlId;
        required ||= Boolean(el.props.required);
        return cloneElement(el, {
          id:controlId,
          'aria-labelledby': el.props['aria-labelledby']||(!el.props['aria-label']?`${id}-label`:undefined),
          'aria-describedby':[el.props['aria-describedby'],hint&&`${id}-hint`,error&&`${id}-error`].filter(Boolean).join(' ')||undefined,
          'aria-invalid':error?true:el.props['aria-invalid'],
        });
      }
      return el.props.children ? cloneElement(el, {}, annotate(el.props.children)) : el;
    });
  const content=annotate(children);
  return (
    <div className={`field ${className}`}>
      <div className="field-label"><label id={`${id}-label`} htmlFor={firstControl}>{label}</label>
        {required&&<span className="required-indicator" aria-hidden="true">*</span>}
      </div>
      {content}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      {error && <small id={`${id}-error`} className="field-error">{error}</small>}
    </div>
  );
}
export function Select({ children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="select-wrap">
      <select {...props}>{children}</select>
      <ChevronDown size={15} aria-hidden="true"/>
    </div>
  );
}
export function Badge({ status, overdue = false }: { status: string; overdue?: boolean }) {
  const style = ['CLOSED', 'RECEIVED', 'AVAILABLE', 'APPROVED', 'RESOLVED', 'COMMITTED'].includes(
    status,
  )
    ? 'green'
    : ['DISCREPANCY', 'REJECTED', 'LOST', 'RETIRED'].includes(status)
      ? 'red'
      : [
            'OPEN',
            'PENDING',
            'PARTIAL',
            'WAITING',
            'AWAITING',
            'QUARANTINE',
            'INVESTIGATION',
          ].includes(status)
        ? 'amber'
        : 'blue';
  return (
    <span className="badges">
      <span className={`badge ${style}`}>
        <i />
        {labels[status] || status}
      </span>
      {overdue && (
        <span className="badge red">
          <i />
          Em atraso
        </span>
      )}
    </span>
  );
}
export function Empty({
  title = 'Nenhum registro por aqui',
  description = 'Os registros da operação aparecerão aqui assim que forem cadastrados.',
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Inbox size={28} />
      </div>
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
export function Skeleton({variant='content'}:{variant?:'content'|'table'}={}) {
  return (
    <div className="skeleton-group" role="status" aria-label="Carregando informações" data-variant={variant}>
      <div className="skeleton" />
      <div className="skeleton" />
      <div className="skeleton" />
    </div>
  );
}
export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [closing,setClosing]=useState(false);
  const [confirmDiscard,setConfirmDiscard]=useState(false);
  const keepEditing=useRef<HTMLButtonElement>(null);
  const closeRef=useRef(onClose);
  closeRef.current=onClose;
  const subtitleId=useId();
  const closeDialog=()=>{
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)closeRef.current();
    else setClosing(true);
  };
  const requestClose=()=>{
    if(confirmDiscard){setConfirmDiscard(false);return;}
    if(ref.current?.querySelector('form[data-unsaved=true]')){
      setConfirmDiscard(true);
      return;
    }
    closeDialog();
  };
  useDialogFocus(ref,true,requestClose);
  useEffect(()=>{if(confirmDiscard)keepEditing.current?.focus();},[confirmDiscard]);
  useEffect(()=>{
    if(!closing)return;
    const timer=setTimeout(()=>closeRef.current(),200);
    return ()=>clearTimeout(timer);
  },[closing]);
  return (
    <div
      className="modal-overlay"
      data-closing={closing||undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={subtitle?subtitleId:undefined}
        tabIndex={-1}
        className={`modal ${wide ? 'wide' : ''}`}
      >
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p id={subtitleId}>{subtitle}</p>}
          </div>
          <button type="button" className="icon-button" title="Fechar janela" aria-label="Fechar janela" onClick={requestClose}>
            <X size={20} />
          </button>
        </div>
        {confirmDiscard&&<div className="notice amber discard-notice" role="alert">
          <strong>Descartar alterações sem salvar?</strong>
          <div>
            <button type="button" ref={keepEditing} className="button secondary" onClick={()=>setConfirmDiscard(false)}>Continuar editando</button>
            <Button type="button" variant="ghost" onClick={closeDialog}>Descartar alterações</Button>
          </div>
        </div>}
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
type SortState = { key: string; direction: 'asc' | 'desc' };
declare module '@tanstack/react-table' {
  interface ColumnMeta<TData extends RowData, TValue> {
    renderRow?: (row: TData) => ReactNode;
    headerContent?: ReactNode;
    sortable?: boolean;
  }
}
function DataCell({column,row,getValue}: CellContext<any,unknown>) {
  const render=column.columnDef.meta?.renderRow;
  return render ? render(row.original) : String(getValue() ?? '—');
}
export function ContentHeader({column}: HeaderContext<any,unknown>) {
  return column.columnDef.meta?.headerContent;
}
export function dataColumn(key:string, title:string, renderRow?:(row:any)=>ReactNode, sortable=false): ColumnDef<any> {
  return {accessorKey:key, header:title, cell:DataCell, meta:{renderRow,sortable}};
}
function SortIcon({ direction }: { direction?: SortState['direction'] }) {
  const Icon = direction === 'asc' ? ArrowUp : direction === 'desc' ? ArrowDown : ArrowUpDown;
  return <Icon size={15} aria-hidden="true" />;
}

function MobileRecords({ table, sort, onSort }: {
  table: Table<any>;
  sort?: SortState;
  onSort?: (key: string) => void;
}) {
  const headers = table.getFlatHeaders();
  const select = headers.find(h => h.id === 'select');
  return <div className="mobile-record-list">
    <div className="mobile-record-tools">
      {select && <label>{flexRender(select.column.columnDef.header, select.getContext())}Selecionar página</label>}
      {onSort && headers.filter(h => h.column.columnDef.meta?.sortable).map(h =>
        <button key={h.id} type="button" className="sort" onClick={() => onSort(h.id)}>
          Ordenar por {String(h.column.columnDef.header).toLocaleLowerCase('pt-BR')}
          <SortIcon direction={sort?.key === h.id ? sort.direction : undefined} />
          {sort?.key === h.id && <span>({sort.direction === 'asc' ? 'crescente' : 'decrescente'})</span>}
        </button>)}
    </div>
    {table.getRowModel().rows.map(row => {
      const cells = row.getVisibleCells();
      const render = (cell: typeof cells[number]) => flexRender(cell.column.columnDef.cell, cell.getContext());
      const selection = cells.find(c => c.column.id === 'select');
      const status = cells.find(c => ['status','active'].includes(c.column.id));
      const actions = cells.find(c => c.column.id === 'actions');
      const fields = cells.filter(c => c !== selection && c !== status && c !== actions);
      const [primary, ...rest] = fields;
      const highlights = rest.filter(c => ['name','pending','dueDate'].includes(c.column.id));
      const more = rest.filter(c => !highlights.includes(c));
      const facts = (items: typeof cells) => <dl>{items.map(c =>
        <div key={c.id}><dt>{String(c.column.columnDef.header).toLocaleLowerCase('pt-BR')}</dt><dd>{render(c)}</dd></div>)}</dl>;
      return <article className="mobile-record" key={row.id}>
        <header>{selection && render(selection)}{primary && <div className="mobile-record-id">
          <span>{String(primary.column.columnDef.header).toLocaleLowerCase('pt-BR')}</span><strong>{render(primary)}</strong>
        </div>}{status && render(status)}</header>
        {highlights.length > 0 && facts(highlights)}
        {(more.length > 0 || actions) && <details><summary>Detalhes do registro</summary>
          {more.length > 0 && facts(more)}{actions && render(actions)}
        </details>}
      </article>;
    })}
  </div>;
}

export function DataTable({
  columns,
  rows,
  total,
  page,
  onPage,
  loading,
  onSort,
  sort,
  empty,
  pageSize = 20,
}: {
  columns: ColumnDef<any, any>[];
  rows: any[];
  total: number;
  page: number;
  onPage: (p: number) => void;
  loading?: boolean;
  onSort?: (key: string) => void;
  sort?: SortState;
  empty?: ReactNode;
  pageSize?: number;
}) {
  const mobile = useMediaQuery('(max-width: 720px)');
  const table = useReactTable({ columns, data: rows, getCoreRowModel: getCoreRowModel(), getRowId: (row, index) => String(row.id ?? index) });
  if (loading) return <Skeleton variant="table"/>;
  const tableRows=table.getRowModel().rows;
  const deferred=tableRows.length>120;
  const size=deferred?40:Math.max(1,tableRows.length);
  const batches=Array.from({length:Math.ceil(tableRows.length/size)},(_,i)=>tableRows.slice(i*size,(i+1)*size));
  return (
    <>
      {!rows.length ? (empty ?? <Empty />) : mobile ? <MobileRecords key={page} table={table} sort={sort} onSort={onSort} /> :
      <div className="table-scroll shared-data-table" tabIndex={0} role="region" aria-label="Tabela de registros">
        <table>
          <thead>
            {table.getHeaderGroups().map((h) => (
              <tr key={h.id}>
                {h.headers.map((c) => (
                  <th key={c.id} scope="col" aria-sort={sort?.key === c.id ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {onSort && c.column.columnDef.meta?.sortable ? (
                      <button className="sort" type="button" onClick={() => onSort(c.id)}>
                        {flexRender(c.column.columnDef.header, c.getContext())}
                        <SortIcon direction={sort?.key === c.id ? sort.direction : undefined} />
                      </button>
                    ) : (
                      flexRender(c.column.columnDef.header, c.getContext())
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          {batches.map((batch,index)=><tbody key={index} className={deferred?'table-row-batch':undefined}
            style={deferred?{'--batch-size':batch.length} as React.CSSProperties:undefined}>
            {batch.map((row) => (
              <tr key={row.id}>
                {row.getVisibleCells().map((c) => (
                  <td key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                ))}
              </tr>
            ))}
          </tbody>)}
        </table>
      </div>}
      <div className="table-footer">
        <span>
          {number(total)} registro{total === 1 ? '' : 's'} · Página {page} de{' '}
          {Math.max(1, Math.ceil(total / pageSize))}
        </span>
        <div>
          <button
            className="icon-button"
            disabled={page === 1}
            aria-label="Página anterior"
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            className="icon-button"
            disabled={page * pageSize >= total}
            aria-label="Próxima página"
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
    </>
  );
}
