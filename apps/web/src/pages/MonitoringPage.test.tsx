import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MonitoringPage } from '@/pages/MonitoringPage';
import type {
  ProfileView,
  ScheduleRecordView,
  SchedulesPage,
  Slot,
  Specialty,
  SpecialtiesResponse,
  WatchView,
} from '@/types/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeSlot(overrides: Partial<Slot> = {}): Slot {
  return {
    codRel: 'rel-1',
    apeNomProf: 'DRA. LOPEZ',
    desServHosp: 'Medicina General',
    desActHosp: 'Consulta Externa',
    desSubActHosp: 'Medicina',
    progServir: null,
    codActividad: '0101',
    codSubActividad: '010101',
    codProgAsis: 'prog-1',
    consultorio: 'C-101',
    fechaCitaProg: '2026-12-22',
    turnoIni: '08:00',
    turnoFin: '12:00',
    hora: '09:00',
    nroCupo: 2,
    ...overrides,
  };
}

function makeWatch(id: string, overrides: Partial<WatchView> = {}): WatchView {
  return {
    id,
    codServicioHosp: '01',
    desServicioHosp: 'Medicina General',
    codActSubAct: '0101',
    desActHosp: 'Consulta Externa',
    desSubActHosp: 'Medicina',
    codTurnoDeseado: '1',
    desTurnoDeseado: 'Mañana',
    enabled: true,
    lastCheckedAt: '2026-12-20T11:00:00.000Z',
    lastStatus: 'ok',
    lastError: null,
    lastAvailableAt: '2026-12-20T11:00:00.000Z',
    lastNotifiedAt: '2026-12-20T11:00:00.000Z',
    availability: {
      totalCupos: 2,
      slots: [makeSlot()],
    },
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-20T11:00:00.000Z',
    ...overrides,
  };
}

function makeProfile(overrides: Partial<ProfileView> = {}): ProfileView {
  return {
    linked: true,
    codCentro: '409',
    desCentro: 'CAP III Metropolitano',
    nombreCompleto: 'PEREZ GARCIA JUAN CARLOS',
    tipoDocumento: '1',
    numeroDocumento: '00000010',
    tokenStatus: 'valid',
    tokenError: null,
    tokenExpiresAt: '2026-12-21T11:00:00.000Z',
    tokenUpdatedAt: '2026-12-20T10:00:00.000Z',
    specialtiesFetchedAt: '2026-12-20T10:00:00.000Z',
    specialtiesError: null,
    specialtiesCached: true,
    telegramChatId: '123456',
    telegramGlobalFallback: false,
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeSchedule(id: string, overrides: Partial<ScheduleRecordView> = {}): ScheduleRecordView {
  return {
    id,
    watchId: 'w1',
    codCentro: '409',
    signature: `sig-${id}`,
    totalCupos: 3,
    slots: [makeSlot({ apeNomProf: 'DR. RAMOS', consultorio: 'B-202', nroCupo: 3 })],
    detectedAt: '2026-12-20T11:05:00.000Z',
    watch: {
      id: 'w1',
      codServicioHosp: '01',
      desServicioHosp: 'Medicina General',
      codActSubAct: '0101',
      desActHosp: 'Consulta Externa',
      desSubActHosp: 'Medicina',
      codTurnoDeseado: '1',
      desTurnoDeseado: 'Mañana',
    },
    ...overrides,
  };
}

const SPECIALTIES: Specialty[] = [
  {
    codServicioHosp: '01',
    desServicioHosp: 'Medicina General',
    activities: [
      {
        codActSubAct: '0101',
        desActHosp: 'Consulta Externa',
        desSubActHosp: 'Medicina',
        shifts: [
          { codTurnoDeseado: '0', desTurnoDeseado: 'Cualquier turno' },
          { codTurnoDeseado: '1', desTurnoDeseado: 'Mañana' },
          { codTurnoDeseado: '2', desTurnoDeseado: 'Tarde' },
          { codTurnoDeseado: '3', desTurnoDeseado: 'Noche' },
        ],
      },
    ],
  },
];

function specialtiesResponse(): SpecialtiesResponse {
  return {
    codCentro: '409',
    fetchedAt: '2026-12-20T10:00:00.000Z',
    fromCache: false,
    specialties: SPECIALTIES,
  };
}

type Handler = (init?: RequestInit) => Response | Promise<Response>;

function mockFetch(handlers: Record<string, Handler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const handler = handlers[`${method} ${url}`];
    if (handler === undefined) {
      throw new Error(`Petición no simulada: ${method} ${url}`);
    }
    return handler(init);
  });
}

function renderMonitoring() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/monitoreo']}>
        <Routes>
          <Route path="/app/monitoreo" element={<MonitoringPage />} />
          <Route path="/app/perfil" element={<div>Perfil</div>} />
          <Route path="/app/notificaciones" element={<div>Notificaciones</div>} />
          <Route path="/login" element={<div>Login</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function emptySchedules(): SchedulesPage {
  return { items: [], total: 0, page: 1, pageSize: 10 };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MonitoringPage', () => {
  it('muestra monitoreos, disponibilidad, estado y ejecuta Comprobar ahora con resumen', async () => {
    const user = userEvent.setup();
    const w1 = makeWatch('w1');
    const w2 = makeWatch('w2', {
      codServicioHosp: '02',
      desServicioHosp: 'Cardiología',
      codActSubAct: '0201',
      desActHosp: 'Consulta Cardiológica',
      desSubActHosp: 'Cardiología',
      codTurnoDeseado: '2',
      desTurnoDeseado: 'Tarde',
      enabled: false,
      availability: null,
      lastStatus: 'error',
      lastError: 'EsSalud no respondió',
      lastCheckedAt: '2026-12-20T11:05:00.000Z',
      lastAvailableAt: null,
      lastNotifiedAt: null,
    });
    let checkBody: unknown = null;

    const fetchMock = mockFetch({
      'GET /api/me/profile': () => jsonResponse(makeProfile()),
      'GET /api/me/watches': () => jsonResponse({ items: [w1, w2] }),
      'GET /api/me/schedules?page=1&pageSize=10': () => jsonResponse(emptySchedules()),
      'POST /api/me/check': (init) => {
        checkBody = init?.body !== undefined ? JSON.parse(String(init.body)) : null;
        return jsonResponse({
          checked: 1,
          results: [
            {
              watchId: 'w1',
              status: 'ok',
              hasAvailability: true,
              newAvailability: true,
              notificationId: 'n-1',
            },
          ],
        });
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMonitoring();

    expect(await screen.findByRole('heading', { name: 'Monitoreo de citas' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Medicina General' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cardiología' })).toBeInTheDocument();

    expect(screen.getByText('2 cupos disponibles')).toBeInTheDocument();
    expect(screen.getByText('1 horario en 1 fecha')).toBeInTheDocument();
    expect(screen.getByText('DRA. LOPEZ')).toBeInTheDocument();
    expect(screen.getByText('C-101')).toBeInTheDocument();
    expect(screen.getByText('EsSalud no respondió')).toBeInTheDocument();
    expect(screen.getByText('Comprobación correcta')).toBeInTheDocument();
    expect(screen.getByText('Error en la comprobación')).toBeInTheDocument();

    const activeCard = screen.getByText('Monitoreos activos').closest('.stat-card');
    expect(activeCard).not.toBeNull();
    expect(within(activeCard as HTMLElement).getByText('1')).toBeInTheDocument();
    const slotsCard = screen.getByText('Cupos disponibles ahora').closest('.stat-card');
    expect(within(slotsCard as HTMLElement).getByText('2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Comprobar ahora' }));

    expect(await screen.findByText('Comprobación completada')).toBeInTheDocument();
    expect(screen.getByText(/Se comprobó 1 monitoreo\./)).toBeInTheDocument();
    expect(screen.getByText(/Se detectaron nuevos cupos en 1 monitoreo/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Notificaciones' })).toHaveAttribute('href', '/app/notificaciones');
    expect(checkBody).toEqual({});
  });

  it('alterna enabled y elimina un monitoreo con confirmación', async () => {
    const user = userEvent.setup();
    let watches: WatchView[] = [
      makeWatch('w1', {
        availability: null,
        lastStatus: null,
        lastCheckedAt: null,
        lastAvailableAt: null,
        lastNotifiedAt: null,
      }),
    ];
    let patchBody: unknown = null;
    let deleteRequests = 0;

    const fetchMock = mockFetch({
      'GET /api/me/profile': () => jsonResponse(makeProfile()),
      'GET /api/me/watches': () => jsonResponse({ items: watches }),
      'GET /api/me/schedules?page=1&pageSize=10': () => jsonResponse(emptySchedules()),
      'PATCH /api/me/watches/w1': (init) => {
        patchBody = init?.body !== undefined ? JSON.parse(String(init.body)) : null;
        const current = watches[0]!;
        const updated: WatchView = { ...current, enabled: !current.enabled };
        watches = [updated];
        return jsonResponse(updated);
      },
      'DELETE /api/me/watches/w1': () => {
        deleteRequests += 1;
        watches = [];
        return new Response(null, { status: 204 });
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMonitoring();

    expect(await screen.findByRole('heading', { name: 'Medicina General' })).toBeInTheDocument();
    const toggle = screen.getByRole('switch');
    expect(toggle).toBeChecked();
    expect(screen.getByText('Activo')).toBeInTheDocument();

    await user.click(toggle);

    await waitFor(() => expect(patchBody).toEqual({ enabled: false }));
    await waitFor(() => expect(screen.getByRole('switch')).not.toBeChecked());
    expect(screen.getByText('Inactivo')).toBeInTheDocument();

    const card = screen.getByRole('article', { name: 'Medicina General' });
    await user.click(within(card).getByRole('button', { name: 'Eliminar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Eliminar monitoreo' });
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar monitoreo' }));

    expect(await screen.findByText(/Se eliminó el monitoreo/)).toBeInTheDocument();
    expect(await screen.findByText('Aún no tienes monitoreos')).toBeInTheDocument();
    expect(deleteRequests).toBe(1);
  });

  it('abre el modal de creación y crea un monitoreo', async () => {
    const user = userEvent.setup();
    let watches: WatchView[] = [];
    let createBody: unknown = null;
    const createdWatch = makeWatch('w-new', {
      codTurnoDeseado: '1',
      desTurnoDeseado: 'Mañana',
      availability: null,
      lastStatus: null,
      lastCheckedAt: null,
      lastAvailableAt: null,
      lastNotifiedAt: null,
    });

    const fetchMock = mockFetch({
      'GET /api/me/profile': () => jsonResponse(makeProfile()),
      'GET /api/me/watches': () => jsonResponse({ items: watches }),
      'GET /api/me/schedules?page=1&pageSize=10': () => jsonResponse(emptySchedules()),
      'GET /api/me/specialties': () => jsonResponse(specialtiesResponse()),
      'POST /api/me/watches': (init) => {
        createBody = init?.body !== undefined ? JSON.parse(String(init.body)) : null;
        watches = [createdWatch];
        return jsonResponse(createdWatch, 201);
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMonitoring();

    expect(await screen.findByText('Aún no tienes monitoreos')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Agregar monitoreo' }));

    const dialog = await screen.findByRole('dialog', { name: 'Agregar monitoreo' });
    const activityButton = await within(dialog).findByRole('button', { name: /Consulta Externa/ });
    await user.click(activityButton);
    await user.click(within(dialog).getByRole('button', { name: /1 Mañana/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Crear monitoreo' }));

    await waitFor(() => expect(createBody).not.toBeNull());
    expect(createBody).toEqual({
      codServicioHosp: '01',
      codActSubAct: '0101',
      codTurnoDeseado: '1',
    });
    expect(await screen.findByText(/Se creó el monitoreo para Medicina General/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('heading', { name: 'Medicina General' })).toBeInTheDocument();
  });

  it('muestra el error 409 al intentar crear un monitoreo duplicado y permite cerrar con Escape', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch({
      'GET /api/me/profile': () => jsonResponse(makeProfile()),
      'GET /api/me/watches': () => jsonResponse({ items: [makeWatch('w1')] }),
      'GET /api/me/schedules?page=1&pageSize=10': () => jsonResponse(emptySchedules()),
      'GET /api/me/specialties': () => jsonResponse(specialtiesResponse()),
      'POST /api/me/watches': () =>
        jsonResponse({ statusCode: 409, message: 'Ya existe un monitoreo para esa especialidad y turno.' }, 409),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMonitoring();

    expect(await screen.findByRole('heading', { name: 'Medicina General' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Agregar monitoreo' }));

    const dialog = await screen.findByRole('dialog', { name: 'Agregar monitoreo' });
    await user.click(await within(dialog).findByRole('button', { name: /Consulta Externa/ }));
    await user.click(within(dialog).getByRole('button', { name: /2 Tarde/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Crear monitoreo' }));

    expect(
      await within(dialog).findByText('Ya existe un monitoreo para esa especialidad y turno.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Agregar monitoreo' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('muestra el error del catálogo (409) con enlace al perfil', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/me/profile': () => jsonResponse(makeProfile()),
        'GET /api/me/watches': () => jsonResponse({ items: [makeWatch('w1')] }),
        'GET /api/me/schedules?page=1&pageSize=10': () => jsonResponse(emptySchedules()),
        'GET /api/me/specialties': () =>
          jsonResponse({ statusCode: 409, message: 'Vincula tu perfil de EsSalud para continuar.' }, 409),
      }),
    );

    renderMonitoring();

    await screen.findByRole('heading', { name: 'Medicina General' });
    await user.click(screen.getByRole('button', { name: 'Agregar monitoreo' }));

    const dialog = await screen.findByRole('dialog', { name: 'Agregar monitoreo' });
    expect(await within(dialog).findByText('Perfil sin vincular')).toBeInTheDocument();
    expect(within(dialog).getByText('Vincula tu perfil de EsSalud para continuar.')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Ir a Perfil EsSalud' })).toHaveAttribute(
      'href',
      '/app/perfil',
    );
  });

  it('muestra el historial de horarios, detalle expandible, paginación y filtro', async () => {
    const user = userEvent.setup();
    const page1 = {
      items: [makeSchedule('s1')],
      total: 11,
      page: 1,
      pageSize: 10,
    };
    const page2 = {
      items: [makeSchedule('s2', { totalCupos: 5, detectedAt: '2026-12-19T09:00:00.000Z' })],
      total: 11,
      page: 2,
      pageSize: 10,
    };

    const fetchMock = mockFetch({
      'GET /api/me/profile': () => jsonResponse(makeProfile()),
      'GET /api/me/watches': () => jsonResponse({ items: [makeWatch('w1')] }),
      'GET /api/me/schedules?page=1&pageSize=10': () => jsonResponse(page1),
      'GET /api/me/schedules?page=2&pageSize=10': () => jsonResponse(page2),
      'GET /api/me/schedules?page=1&pageSize=10&watchId=w1': () =>
        jsonResponse({ ...page2, page: 1 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMonitoring();

    expect(await screen.findByRole('heading', { name: 'Historial de horarios detectados' })).toBeInTheDocument();
    const scheduleHeading = await screen.findByRole('heading', {
      level: 3,
      name: /Medicina General · Consulta Externa · Medicina · Mañana/,
    });
    const scheduleCard = scheduleHeading.closest('article');
    expect(scheduleCard).not.toBeNull();
    expect(within(scheduleCard as HTMLElement).getByText('3 cupos')).toBeInTheDocument();
    expect(screen.getByText(/Página 1 de 2/)).toBeInTheDocument();

    await user.click(within(scheduleCard as HTMLElement).getByRole('button', { name: 'Ver detalle' }));
    expect(await within(scheduleCard as HTMLElement).findByText('DR. RAMOS')).toBeInTheDocument();
    expect(within(scheduleCard as HTMLElement).getByText('B-202')).toBeInTheDocument();
    expect(
      within(scheduleCard as HTMLElement).getByRole('button', { name: 'Ocultar detalle' }),
    ).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText(/Página 2 de 2/)).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes('/api/me/schedules?page=2&pageSize=10')),
    ).toBe(true);

    await user.selectOptions(screen.getByLabelText('Filtrar por monitoreo'), 'w1');
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes('/api/me/schedules?page=1&pageSize=10&watchId=w1'),
        ),
      ).toBe(true);
    });
    expect(await screen.findByText(/Página 1 de 2/)).toBeInTheDocument();
  });

  it('muestra alerta y deshabilita la comprobación si el perfil no está vinculado', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/me/profile': () =>
          jsonResponse(makeProfile({ linked: false, tokenStatus: 'unlinked', tokenError: null })),
        'GET /api/me/watches': () =>
          jsonResponse({
            items: [makeWatch('w1', { availability: null, lastStatus: null, lastCheckedAt: null })],
          }),
        'GET /api/me/schedules?page=1&pageSize=10': () => jsonResponse(emptySchedules()),
      }),
    );

    renderMonitoring();

    expect(await screen.findByText('Tu perfil de EsSalud no está vinculado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Actualizar credenciales en el perfil' })).toHaveAttribute(
      'href',
      '/app/perfil',
    );
    expect(screen.getByRole('button', { name: 'Comprobar ahora' })).toBeDisabled();
    expect(await screen.findByText('Aún no se han detectado horarios con cupos.')).toBeInTheDocument();
  });
});
