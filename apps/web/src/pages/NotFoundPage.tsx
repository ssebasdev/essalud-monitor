import { Link } from 'react-router-dom';

import { Brand } from '@/components/Brand';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

export function NotFoundPage() {
  useDocumentTitle('Página no encontrada');
  return (
    <main className="notfound">
      <div className="notfound__card">
        <Brand />
        <p className="notfound__code">404</p>
        <h1 className="notfound__title">No encontramos esta página</h1>
        <p className="notfound__text">
          La dirección que abriste no existe o fue movida. Vuelve al inicio para continuar.
        </p>
        <Link className="btn btn--primary btn--md" to="/">
          <span>Volver al inicio</span>
        </Link>
      </div>
    </main>
  );
}
