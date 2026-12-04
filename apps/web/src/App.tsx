import { accessibleModules, ModuleNav, PortalHome } from './portal-modules';
import { createContext, lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type FormEvent } from 'react';
import { Link, useLocation, Routes, Route } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Building2,
  ShieldCheck,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ChevronDown,
  Truck,
  Workflow,
  UserRound,
  UserRoundPlus,
  Sun,
  Moon,
  Eye,
  EyeOff,
  ArrowRight,
  LockKeyhole,
  Menu,
  Maximize,
  MoreHorizontal,
  RadioTower,
  KeyRound,
  X,
  WifiOff,
} from 'lucide-react';
import { api, save, setCsrf, can, roleNames, type User } from './api';
import { Button, Field, useFeedback, Skeleton, Modal } from './ui';
import { IntegrationHeader } from './ssa/IntegrationHeader';
import { ContextSwitcher } from './ContextSwitcher';
import { GlobalSearch } from './layout/GlobalSearch';
import { ShellNavigation } from './layout/ShellNavigation';
import { OperationalClock } from './layout/OperationalClock';
import { useDialogFocus } from './layout/useDialogFocus';
import { useMediaQuery,useOnline } from './layout/useMediaQuery';
import './layout/layout.css';
const NotificationsCenter=lazy(()=>import('./NotificationsCenter').then(m=>({default:m.NotificationsCenter})));
const TrackingPage=lazy(()=>import('./tracking').then(m=>({default:m.TrackingPage})));
const Tower=lazy(()=>import('./ssa/Tower').then(m=>({default:m.Tower})));
const LazyTV=lazy(()=>import('./ssa/OperationalTV').then(m=>({default:m.TV})));
const PalletDashboard=lazy(()=>import('./PalletTrips').then(m=>({default:m.PalletDashboard})));
const PalletTrips=lazy(()=>import('./PalletTrips').then(m=>({default:m.PalletTrips})));
const Dashboard=lazy(()=>import('./Dashboard').then(m=>({default:m.Dashboard})));
const ControlDashboard=lazy(()=>import('./ssa/ControlDashboard').then(m=>({default:m.ControlDashboard})));
const ModulePage=lazy(()=>import('./pages').then(m=>({default:m.ModulePage})));
const BalancesPage=lazy(()=>import('./pages').then(m=>({default:m.BalancesPage})));
const PendingPage=lazy(()=>import('./pages').then(m=>({default:m.PendingPage})));
const StockPage=lazy(()=>import('./pages').then(m=>({default:m.StockPage})));
const SearchPage=lazy(()=>import('./pages').then(m=>({default:m.SearchPage})));
const OperationDialog=lazy(()=>import('./forms').then(m=>({default:m.OperationDialog})));
const AdvancedReports=lazy(()=>import('./advanced-pages').then(m=>({default:m.AdvancedReports})));
const AdvancedImport=lazy(()=>import('./advanced-pages').then(m=>({default:m.AdvancedImport})));
const AdvancedSettings=lazy(()=>import('./advanced-pages').then(m=>({default:m.AdvancedSettings})));
const OperationsPage=lazy(()=>import('./advanced-pages').then(m=>({default:m.OperationsPage})));
const PendingHub=lazy(()=>import('./advanced-pages').then(m=>({default:m.PendingHub})));
function TV(props:ComponentProps<typeof LazyTV>){return <Suspense fallback={<div className="route-loading" role="status"><Skeleton/></div>}><LazyTV {...props}/></Suspense>;}
type PortalContext = {
  user: User;
  open: (type: string, record?: any) => void;
  refresh: () => Promise<void>;
  dark?: boolean;
  toggleTheme?: () => void;
};
export const Portal = createContext<PortalContext>(null!);
export const usePortal = () => useContext(Portal);
function Login({ onLogin }: { onLogin: () => void }) {
  const [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [recover, setRecover] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [received, setReceived] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [errors,setErrors]=useState<{username?:string;password?:string;code?:string}>({});
  const submitting=useRef(false);
  const { toast } = useFeedback();
  const reset = new URLSearchParams(location.search).get('reset');
  const submit = async (event:FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(submitting.current)return;
    const form=event.currentTarget,values=new FormData(form);
    const username=String(values.get('username')||'').trim();
    const password=String(values.get('password')||'');
    const code=String(values.get('code')||'');
    const validation={
      username:username?undefined:'Informe seu usuário ou e-mail.',
      password:password?undefined:'Informe sua senha.',
      code:mfaRequired&&!/^\d{6}$/.test(code)?'Informe os seis dígitos do autenticador.':undefined,
    };
    setErrors(validation);
    const invalid=Object.entries(validation).find(([,message])=>message)?.[0];
    if(invalid){(form.elements.namedItem(invalid) as HTMLInputElement|null)?.focus();return;}
    submitting.current=true;
    setBusy(true);
    try {
      const r = await save('/auth/login', {username,password,...(code?{code}:{})});
      setCsrf(r.csrf);
      onLogin();
    } catch (e: any) {
      if (e.mfaRequired) setMfaRequired(true);
      toast(e.message, true);
    } finally {
      submitting.current=false;
      setBusy(false);
    }
  };
  return (
    <div className="patrus-access">
      <div className="access-frame">
        <header className="access-mast"><span className="access-logo"><img src="/patrus-logo.webp" alt="Patrus Transportes"/></span></header>
        <div className="access-scene">
          <section className="access-story">
            <div><span className="access-rule" aria-hidden="true"/><h2>Portal <span>Operacional</span></h2>
            <p>Gestão e operação logística com mais agilidade, segurança e eficiência.</p></div>
          </section>
      <main className="access-panel">
        <div className="access-card">
          <h1>{reset ? 'Recupere seu acesso' : requesting ? 'Solicitar acesso' : 'Acesse sua conta'}</h1>
          {!reset && !requesting && <p className="access-intro">Entre com suas credenciais para acessar o Portal Operacional.</p>}
          {reset && <p>Defina uma nova senha para sua conta.</p>}
          {reset ? (
            <PasswordForm reset={reset} />
          ) : requesting ? (
            <form key="request" className="access-request" onSubmit={async event => {
              event.preventDefault();
              if (submitting.current) return;
              const data = Object.fromEntries(new FormData(event.currentTarget));
              submitting.current = true;
              setBusy(true);
              try {
                await save('/auth/request-access', data);
                setReceived(true);
                setRequesting(false);
              } catch (error) {
                toast(error instanceof Error ? error.message : 'Falha ao solicitar acesso.', true);
              } finally {
                submitting.current = false;
                setBusy(false);
              }
            }}>
              {[
                ['name','Nome completo','name'], ['email','E-mail corporativo','email'],
                ['registration','Matrícula','off'], ['branchCode','Código da filial','off'],
              ].map(([name,label,autoComplete]) => <Field key={name} label={label}><input name={name}
                type={name === 'email' ? 'email' : 'text'} autoComplete={autoComplete}
                required maxLength={name === 'email' ? 200 : 120} placeholder={name === 'branchCode' ? 'Ex.: SSA' : undefined}/></Field>)}
              <Field label="Crie sua senha"><input name="password" type="password" required minLength={12}
                maxLength={128} autoComplete="new-password" aria-describedby="access-password-help"/></Field>
              <small id="access-password-help">Use 12 a 128 caracteres, com maiúscula, minúscula, número e símbolo.</small>
              <Button type="submit" busy={busy}>Enviar solicitação</Button>
              <button className="text-button" type="button" disabled={busy} onClick={() => setRequesting(false)}>Voltar ao login</button>
            </form>
          ) : (
            <form key="login" onSubmit={submit} noValidate>
              <Field label="Usuário ou e-mail corporativo" error={errors.username}>
                <div className="access-input"><UserRound size={17} aria-hidden="true"/><input
                  name="username"
                  required
                  autoComplete="username"
                  placeholder="Seu usuário ou e-mail"
                  disabled={busy}
                /></div>
              </Field>
              <Field label="Senha" error={errors.password}>
                <div className="access-input"><LockKeyhole size={17} aria-hidden="true"/>
                  <input
                    name="password"
                    required
                    type={visible ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Digite sua senha"
                    disabled={busy}
                    onKeyDown={e=>setCapsLock(e.getModifierState('CapsLock'))}
                    onKeyUp={e=>setCapsLock(e.getModifierState('CapsLock'))}
                    onBlur={()=>setCapsLock(false)}
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
                    aria-pressed={visible}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </Field>
              {capsLock && <small role="status">Caps Lock ativado.</small>}
              {mfaRequired && (
                <Field label="Código do autenticador" error={errors.code}>
                  <input
                    name="code"
                    inputMode="numeric"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    autoComplete="one-time-code"
                    placeholder="000000"
                  />
                </Field>
              )}
              <button type="button" className="text-button forgot" onClick={() => setRecover(true)}>
                Esqueci minha senha
              </button>
              <Button className="full" busy={busy} type="submit">
                {busy ? 'Entrando...' : <><ArrowRight size={17} />Entrar no portal</>}
              </Button>
            </form>
          )}
          {!reset && !requesting && <button type="button" className="access-secondary" disabled={busy} onClick={() => { setReceived(false); setRequesting(true); }}><UserRoundPlus size={17}/>Solicitar acesso</button>}
          {received && <p role="status">Solicitação recebida. Após a aprovação, entre com seu e-mail e senha.</p>}
          <div className="access-notice">
            <LockKeyhole size={17} />
            <span>
              Ambiente corporativo de acesso restrito.
              <br />
              O administrador da filial aprova os novos cadastros.
            </span>
          </div>
        </div>
      </main>
        </div>
        <div className="access-features"><span><Truck/>Operações logísticas</span><span><Workflow/>Acompanhamento de processos</span><span><ShieldCheck/>Ambiente seguro</span></div>
      </div>
      <footer className="access-footer">Patrus Transportes • Filial SSA — Salvador</footer>
      {recover && (
        <Modal
          title="Recuperar acesso"
          subtitle="Informe seu e-mail corporativo cadastrado."
          onClose={() => setRecover(false)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const email = String(new FormData(e.currentTarget).get('email'));
              setBusy(true);
              try {
                const r = await save('/auth/recover', { email });
                toast(r.message);
                setRecover(false);
              } catch (e: any) {
                toast(e.message, true);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label="E-mail corporativo">
              <input name="email" type="email" required autoComplete="email" />
            </Field>
            <p className="muted">
              Sem integração de e-mail configurada, o administrador receberá a solicitação na
              central de notificações.
            </p>
            <div className="form-footer">
              <Button busy={busy}>Solicitar recuperação</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
export function PasswordForm({
  reset,
  temporary = false,
}: {
  reset?: string;
  temporary?: boolean;
}) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        if (f.get('password') !== f.get('confirm')) return toast('As senhas não conferem.', true);
        setBusy(true);
        try {
          await save(reset ? '/auth/reset' : '/password', {
            token: reset,
            current: f.get('current'),
            password: f.get('password'),
          });
          toast('Senha alterada. Entre com sua nova senha.');
          window.location.assign('/');
        } catch (e: any) {
          toast(e.message, true);
        } finally {
          setBusy(false);
        }
      }}
    >
      {!reset && (
        <Field label={temporary ? 'Senha temporária' : 'Senha atual'}>
          <input name="current" type="password" required autoComplete="current-password" />
        </Field>
      )}
      <Field
        label="Nova senha"
        hint="Pelo menos 12 caracteres, maiúscula, minúscula, número e símbolo."
      >
        <input
          name="password"
          type="password"
          minLength={12}
          maxLength={128}
          required
          autoComplete="new-password"
        />
      </Field>
      <Field label="Confirme a nova senha">
        <input
          name="confirm"
          type="password"
          minLength={12}
          maxLength={128}
          required
          autoComplete="new-password"
        />
      </Field>
      <Button busy={busy} className="full">
        Definir nova senha <KeyRound size={16} />
      </Button>
    </form>
  );
}
function Shell({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [collapsed, setCollapsed] = useState(Boolean(user.preferences?.sidebarCollapsed)),
    [mobile, setMobile] = useState(false),
    [profile, setProfile] = useState(false),
    [dialog, setDialog] = useState<{ type: string; record?: any } | null>(null),
    [searchOpen, setSearchOpen] = useState(false),
    [sourcesOpen, setSourcesOpen] = useState(false),
    [closedGroups,setClosedGroups] = useState<string[]>(user.preferences?.navigationGroups||[]);
  const location = useLocation();
  const compact=useMediaQuery('(max-width: 720px)');
  const reducedMotion=useMediaQuery('(prefers-reduced-motion: reduce)');
  const systemDark=useMediaQuery('(prefers-color-scheme: dark)');
  const online=useOnline();
  const sidebarRef=useRef<HTMLElement>(null),profileRef=useRef<HTMLDivElement>(null),profileButton=useRef<HTMLButtonElement>(null);
  const menuButton=useRef<HTMLButtonElement>(null);
  const routeRef=useRef<HTMLDivElement>(null);
  const mobileOpen=compact&&mobile,sidebarCollapsed=collapsed&&!mobileOpen;
  const closeMenu=()=>{
    setMobile(false);
    requestAnimationFrame(()=>menuButton.current?.focus({preventScroll:true}));
  };
  useDialogFocus(sidebarRef,mobileOpen,closeMenu);
  const client = useQueryClient();
  const { toast } = useFeedback();
  const preferenceQueue=useRef<Promise<unknown>>(Promise.resolve());
  const persistPreference=(patch:Record<string,unknown>)=>{
    preferenceQueue.current=preferenceQueue.current.catch(()=>{}).then(async()=>{
      const preferences=await save('/account/preferences',patch);
      client.setQueryData(['account'],(account:any)=>account?{...account,user:{...account.user,preferences}}:account);
    }).catch((error:Error)=>toast(error.message,true));
  };
  const [themeChoice,setThemeChoice]=useState(user.preferences?.theme||'light');
  useEffect(()=>setThemeChoice(user.preferences?.theme||'light'),[user.preferences?.theme,user.id]);
  const dark=themeChoice==='dark'||(themeChoice==='system'&&systemDark);
  const toggleTheme=()=>{const value=dark?'light':'dark';setThemeChoice(value);persistPreference({theme:value});};
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  useEffect(() => {
    setMobile(false);
    setProfile(false);
  }, [location.pathname]);
  useEffect(()=>{if(!compact)setMobile(false);},[compact]);
  useEffect(()=>{
    if(reducedMotion)return;
    const animation=routeRef.current?.animate([{opacity:.84},{opacity:1}],{duration:190,easing:'ease-out'});
    return ()=>animation?.cancel();
  },[location.pathname,reducedMotion]);
  useEffect(()=>{
    if(!profile)return;
    const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!profileRef.current?.contains(event.target))setProfile(false);};
    const escape=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.key!=='Escape')return;
      setProfile(false);
      profileButton.current?.focus();
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[profile]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);
  const { data: notifications } = useQuery({
    queryKey: ['notifications-header',user.id,user.branchId],
    queryFn: () => api('/notifications-center?pageSize=1'),
    enabled:can(user,'notifications'),
    refetchInterval: 60000,
  });
  useEffect(() => {
    save('/notifications/sync/check', {}).catch(() => {});
  }, []);
  const dashboardMode = location.pathname === '/operacional/dashboard' || (location.pathname === '/' && user.branch.code === 'SSA' && can(user,'operational'));
  const available = accessibleModules(user);
  const resolvedPath=dashboardMode?'/operacional/dashboard':location.pathname.startsWith('/operacional/documentos/')?'/operacional/documentos':location.pathname.startsWith('/operacional/viagens/')?'/operacional/torre':location.pathname;
  const current = available.find(m=>m.sections.some(s=>s.pages.some(p=>p[0]===resolvedPath)));
  const currentPage=current?.sections.flatMap(s=>s.pages).find(p=>p[0]===resolvedPath)?.[1]||'Operação';
  const open = (type: string, record?: any) => setDialog({ type, record });
  const refresh = async () => {
    await client.invalidateQueries();
  };
  const headerTools = <>

              <button className="icon-button shell-fullscreen" type="button" title="Alternar tela cheia" aria-label="Alternar tela cheia" onClick={async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{toast('O navegador não permitiu alternar a tela cheia.',true);}}}><Maximize size={19}/></button>
              <button
                className="icon-button"
                title={dark ? 'Usar tema claro' : 'Usar tema escuro'}
                aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
                onClick={toggleTheme}
              >
                {dark ? <Sun size={19} /> : <Moon size={19} />}
              </button>
  </>;
  const unread = notifications?.unread || 0;
  return (
    <Portal.Provider value={{ user, open, refresh, dark, toggleTheme }}>
      <a className="skip-link" href="#portal-main">Pular para o conteúdo</a>
      <div className={`app ${dashboardMode ? 'ops-shell' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <aside id="portal-sidebar" ref={sidebarRef} tabIndex={-1} inert={compact&&!mobileOpen}
          role={mobileOpen?'dialog':undefined} aria-modal={mobileOpen||undefined}
          aria-label={mobileOpen?'Menu principal':undefined} className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
          {mobileOpen&&<button className="shell-mobile-close" type="button" aria-label="Fechar navegação" onClick={closeMenu}><X size={20}/></button>}
          <Link to="/" className="portal-brand" aria-label="Patrus início">
            <span className="portal-brand-wordmark"><img src="/patrus-logo.png" width="630" height="290" alt="Patrus Transportes"/></span>
            <span className="portal-brand-symbol"><img src="/patrus-symbol.webp" width="200" height="200" alt="Patrus"/></span>
          </Link>
          <div className="workspace">
            <div className="workspace-icon">
              <Building2 size={18} />
            </div>
            {!sidebarCollapsed && (
              <div>
                <strong>Operação {user.branch.code}</strong>
                <span>{user.branch.name}</span>
              </div>
            )}
            {!sidebarCollapsed && online&&<span className="workspace-dot" title="Ambiente conectado" />}
          </div>
          {mobileOpen&&<div className="shell-mobile-branch"><ContextSwitcher/></div>}
          <ShellNavigation focused modules={available} current={current} pathname={resolvedPath} collapsed={sidebarCollapsed} closed={closedGroups} setClosed={value=>{setClosedGroups(value);persistPreference({navigationGroups:value});}}/>
          <div className="sidebar-foot">
            <div className="sidebar-help">
              <ShieldCheck size={17} />
              {!collapsed && <span>Portal operacional</span>}
            </div>
            <button
              onClick={() => {const value=!collapsed;setCollapsed(value);persistPreference({sidebarCollapsed:value});}}
              title={collapsed ? 'Expandir menu' : 'Recolher menu'}
            >
              {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
              <span>{!collapsed && 'Recolher menu'}</span>
            </button>
          </div>
        </aside>
        {mobileOpen && (
          <button
            className="mobile-shade"
            aria-hidden="true"
            tabIndex={-1}
            type="button"
            onClick={closeMenu}
          />
        )}
        <div className="app-main" inert={mobileOpen}>
          <header className="header shell-header">
            <div className="header-left">
              <button
                className="icon-button mobile-toggle"
                ref={menuButton}
                type="button"
                aria-label="Abrir menu"
                aria-expanded={mobileOpen}
                aria-controls="portal-sidebar"
                onClick={() => setMobile(true)}
              >
                <Menu size={21} />
              </button>
              <Link className="ops-mobile-brand" to="/" aria-label="Patrus início"><span className="portal-brand-wordmark"><img src="/patrus-logo.png" width="630" height="290" alt="Patrus Transportes"/></span></Link>
              <nav className="shell-breadcrumb" aria-label="Caminho de navegação"><Link to="/">Portal Operacional</Link><span aria-hidden="true">/</span><span aria-current="page">{currentPage}</span></nav>
            </div>
            {!dashboardMode&&<OperationalClock online={online}/>}
            <div className="header-right">
              <ContextSwitcher />
              <button className="shell-search-trigger" type="button" aria-label="Buscar no portal" aria-keyshortcuts="Control+K Meta+K" onClick={()=>setSearchOpen(true)}><Search size={16} aria-hidden="true"/><span>Buscar no portal</span><kbd aria-hidden="true">Ctrl K</kbd></button>
              {user.branch.code==='SSA'&&can(user,'operational')&&<button className="icon-button" type="button" aria-label="Status da Apisul e do Benner" title="Status da Apisul e do Benner" onClick={()=>setSourcesOpen(true)}><RadioTower size={19}/></button>}
              {dashboardMode ? <details className="ops-shell-tools"><summary aria-label="Mais ferramentas do portal"><MoreHorizontal size={20}/></summary><div><ContextSwitcher/>{headerTools}</div></details> : headerTools}
              <Link
                to="/notifications"
                className="icon-button notification-bell"
                aria-label={`${unread} notificações não lidas`}
              >
                <Bell size={20} />
                {unread > 0 && <i />}
              </Link>
              <div className="profile-wrap" ref={profileRef}>
                <button ref={profileButton} type="button" className="profile-button" aria-expanded={profile}
                  aria-controls={profile?'profile-options':undefined} onClick={() => setProfile(!profile)}>
                  <span className="avatar" aria-hidden="true">
                    {user.name
                      .split(' ')
                      .slice(0, 2)
                      .map((n) => n[0])
                      .join('')}
                  </span>
                  <span className="profile-name">
                    <strong>{user.name}</strong>
                    <small>{roleNames[user.role]}</small>
                  </span>
                  <ChevronDown size={15} aria-hidden="true"/>
                </button>
                {profile && (
                  <div id="profile-options" className="profile-menu">
                    <strong>{user.name}</strong>
                    <small>{user.email}</small>
                    <button
                      onClick={() => {
                        open('account');
                        setProfile(false);
                      }}
                    >
                      Meu perfil e senha
                    </button>
                    <button
                      onClick={() => {
                        open('account');
                        setProfile(false);
                      }}
                    >
                      Preferências e notificações
                    </button>
                    <button
                      onClick={onLogout}
                    >
                      <LogOut size={15} />
                      Sair do portal
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>
          <main id="portal-main" className={['/operacional/torre','/operacional/transferencias'].includes(location.pathname)?'tower-module-route':undefined} tabIndex={-1}>
            {!online&&<div className="offline-banner" role="status"><WifiOff size={17} aria-hidden="true"/>Sem conexão. As informações exibidas podem estar desatualizadas.</div>}
            {!dashboardMode&&<ModuleNav user={user}/>}
            <div className="route-content" ref={routeRef}>
            <Suspense fallback={<div className="route-loading" role="status"><Skeleton/></div>}>
            <Routes>
              <Route path="/" element={user.branch.code==='SSA'&&can(user,'operational')?<ControlDashboard/>:<PortalHome user={user}/>} />
              <Route path="/paletes" element={<Dashboard />} />
              <Route path="/dispatches" element={<ModulePage fixedType="dispatches" />} />
              <Route path="/returns" element={<ModulePage fixedType="returns" />} />
              <Route path="/transfers" element={<ModulePage fixedType="transfers" />} />
              <Route path="/history" element={<ModulePage fixedType="history" />} />
              <Route path="/viagens" element={<PalletDashboard />} />
              <Route path="/viagens/mistas" element={<PalletTrips area="mixed" />} />
              <Route path="/viagens/retornos" element={<PalletTrips area="returns" />} />
              <Route path="/viagens/transferencias" element={<PalletTrips area="transfer" />} />
              <Route path="/viagens/historico" element={<PalletTrips area="history" />} />
              <Route path="/viagens/motoristas" element={<PalletTrips area="drivers" />} />
              <Route path="/apisul" element={<TrackingPage/>}/>
              <Route path="/operacional/*" element={<Tower/>}/>
              <Route path="/transito" element={<ModulePage fixedType="transfers" transit/>}/>
              <Route path="/pending" element={<PendingPage />} />
              <Route path="/balances" element={<BalancesPage />} />
              <Route path="/stock" element={<StockPage />} />
              <Route path="/reports" element={<AdvancedReports />} />
              <Route path="/imports" element={<AdvancedImport />} />
              <Route path="/settings" element={<AdvancedSettings />} />
              <Route path="/maintenance" element={<OperationsPage kind="maintenance" />} />
              <Route path="/stock-actions" element={<OperationsPage kind="stock-actions" />} />
              <Route
                path="/liability-adjustments"
                element={<OperationsPage kind="liability-adjustments" />}
              />
              <Route path="/pending-hub" element={<PendingHub />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/notifications" element={<NotificationsCenter />} />
              <Route path="/activities" element={<PendingPage activities />} />
              <Route path="/:module" element={<ModulePage />} />
              <Route
                path="*"
                element={
                  <div className="empty">
                    <h1>Página não encontrada</h1>
                    <Link to="/">Voltar ao início</Link>
                  </div>
                }
              />
            </Routes>
            </Suspense>
            </div>
          </main>
          <footer className="app-footer">
            <span>Patrus Transportes · Portal Operacional</span>
            <span>
              <i /> Filial {user.branch.code} — {user.branch.name}
            </span>
          </footer>
        </div>
        {dialog && (
          <Suspense fallback={null}>
          <OperationDialog
            key={dialog.type + ':' + (dialog.record?.id || 'new')}
            type={dialog.type}
            record={dialog.record}
            onClose={() => setDialog(null)}
          />
          </Suspense>
        )}
        {searchOpen&&<GlobalSearch user={user} onClose={()=>setSearchOpen(false)}/>}
        {sourcesOpen&&<Modal title="Status das integrações" subtitle="Referências publicadas pelo servidor. Horários em America/Bahia." onClose={()=>setSourcesOpen(false)}><div className="shell-source-modal"><IntegrationHeader/></div>{can(user,'operational','import')&&<p><Link to="/operacional/importacoes" onClick={()=>setSourcesOpen(false)}>Consultar importações Benner</Link></p>}<Link to={['ADMIN','SUPERADMIN'].includes(user.role)?'/operacional/integracoes':'/operacional/apisul'} onClick={()=>setSourcesOpen(false)}>Consultar rastreamento e histórico Apisul</Link></Modal>}
      </div>
    </Portal.Provider>
  );
}
export function App() {
  const { toast } = useFeedback();
  const logout = async () => {
    try {
      await save('/auth/logout', {});
      window.location.replace('/');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Falha ao sair do portal.', true);
    }
  };
  const client = useQueryClient();
  useEffect(() => {
    const expired = () => window.location.replace('/');
    window.addEventListener('patrus:unauthorized', expired);
    return () => window.removeEventListener('patrus:unauthorized', expired);
  }, [client]);
  const account = useQuery({
    queryKey: ['account'],
    queryFn: async ({signal}) => {
      const data=await api('/account',{signal});
      if(data)setCsrf(data.csrf);
      return data;
    },
    retry: false,
    refetchOnWindowFocus: false,
  });
  useLayoutEffect(()=>{
    if(!account.data)document.documentElement.dataset.theme='light';
  },[account.data]);
  useEffect(() => {
    if (account.data) setCsrf(account.data.csrf);
  }, [account.data]);
  if (account.isPending)
    return (
      <div className="app-loading">
        <img src="/patrus-logo.webp" width={540} height={249} alt="Patrus" />
        <Skeleton />
      </div>
    );
  if(account.error&&(account.error as Error & {status?:number}).status!==401&&!account.data)
    return <div className="app-loading"><img src="/patrus-logo.webp" width={540} height={249} alt="Patrus"/>
      <div className="query-state" role="alert"><span>{account.error.message}</span><Button variant="secondary" onClick={()=>void account.refetch()}>Tentar novamente</Button></div>
    </div>;
  if (!account.data)
    return <Login onLogin={() => client.invalidateQueries({ queryKey: ['account'] })} />;
  const user: User = account.data.user;
  if (user.mustChangePassword)
    return (
      <div className="password-page">
        <div className="password-card">
          <img src="/patrus-logo.webp" width={540} height={249} alt="Patrus" />
          <span className="eyebrow">PRIMEIRO ACESSO</span>
          <h1>Crie sua senha pessoal.</h1>
          <p className="muted">
            Esta etapa protege sua conta e libera o acesso aos módulos operacionais.
          </p>
          <PasswordForm temporary />
        </div>
      </div>
    );
  if(user.role==='MONITOR') return <Portal.Provider value={{user,open:()=>{},refresh:async()=>{await client.invalidateQueries({queryKey:['ssa']});}}}><TV onLogout={logout}/></Portal.Provider>;
  return (
    <Shell
      user={user}
      onLogout={logout}
    />
  );
}
