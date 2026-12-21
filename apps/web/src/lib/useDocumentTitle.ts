import { useEffect } from 'react';

const APP_NAME = 'EsSalud Monitor';

/** Actualiza el título del documento con el nombre de la app. */
export function useDocumentTitle(title?: string): void {
  useEffect(() => {
    document.title = title !== undefined && title.length > 0 ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}
