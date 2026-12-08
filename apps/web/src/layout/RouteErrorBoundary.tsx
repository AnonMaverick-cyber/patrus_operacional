import {Component, type ReactNode} from 'react';
import {Link, useLocation} from 'react-router-dom';
import {Button} from '../ui';

class ErrorBoundary extends Component<{children: ReactNode; resetKey: string}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  componentDidUpdate(previous: Readonly<{children: ReactNode; resetKey: string}>) {
    if(this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({failed:false});
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="panel query-state" role="alert">
      <h1>Não foi possível exibir esta página</h1>
      <p>Tente abrir a consulta novamente ou volte ao início.</p>
      <div className="ssa-actions">
        <Button onClick={() => this.setState({failed: false})}>Tentar novamente</Button>
        <Link to="/">Voltar ao início</Link>
      </div>
    </section>;
  }
}

export function RouteErrorBoundary({children}: {children: ReactNode}) {
  const location = useLocation();
  return <ErrorBoundary resetKey={location.pathname + location.search}>{children}</ErrorBoundary>;
}
