import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { SlotList } from '@/components/SlotList';
import type { Slot } from '@/types/api';

function makeSlot(overrides: Partial<Slot> = {}): Slot {
  return {
    codRel: 'rel-1',
    apeNomProf: 'PROFESIONAL PRUEBA UNO',
    desServHosp: 'Ginecología',
    desActHosp: 'Atención Médica Ambulatoria',
    desSubActHosp: 'Consulta Médica',
    progServir: '0',
    codActividad: '0101',
    codSubActividad: '010101',
    codProgAsis: 'prog-1',
    consultorio: 'CONS-01',
    fechaCitaProg: '2026-12-21',
    turnoIni: '08:00',
    turnoFin: '12:00',
    hora: '08:24',
    nroCupo: 3,
    ...overrides,
  };
}

const CONTEXT = {
  desServicioHosp: 'GINECOLOGIA',
  desActHosp: 'ATENCION MEDICA AMBULATORIA',
  desSubActHosp: 'CONSULTA MEDICA',
};

describe('SlotList', () => {
  it('agrupa por fecha, oculta datos repetidos y programa 0, y muestra el turno aparte', () => {
    render(
      <SlotList
        context={CONTEXT}
        slots={[
          makeSlot(),
          makeSlot({ hora: '08:36', nroCupo: 4 }),
          makeSlot({
            fechaCitaProg: '2026-12-22',
            hora: '09:00',
            nroCupo: 1,
            apeNomProf: 'PROFESIONAL PRUEBA DOS',
            consultorio: 'C-202',
            progServir: '5',
            desServHosp: 'Cardiología',
          }),
        ]}
      />,
    );

    const firstDay = screen.getByRole('region', { name: /21 dic/i });
    expect(within(firstDay).getByText('2 horarios · 7 cupos')).toBeInTheDocument();
    expect(within(firstDay).getByText('08:24')).toBeInTheDocument();
    expect(within(firstDay).getAllByText('Turno 08:00–12:00')).toHaveLength(2);
    expect(within(firstDay).getAllByText('PROFESIONAL PRUEBA UNO')).toHaveLength(2);
    expect(within(firstDay).getAllByText('CONS-01')).toHaveLength(2);
    expect(within(firstDay).queryByText(/Atención Médica Ambulatoria/i)).not.toBeInTheDocument();
    expect(within(firstDay).queryByText(/Consulta Médica/i)).not.toBeInTheDocument();
    expect(within(firstDay).queryByText(/Ginecología/i)).not.toBeInTheDocument();
    expect(within(firstDay).queryByTitle('Programa')).not.toBeInTheDocument();

    const secondDay = screen.getByRole('region', { name: /22 dic/i });
    expect(within(secondDay).getByTitle('Programa')).toHaveTextContent('Programa 5');
    expect(within(secondDay).getByText('Cardiología')).toBeInTheDocument();
  });

  it('pliega listas largas y permite mostrar todos los horarios', async () => {
    const user = userEvent.setup();
    const slots = Array.from({ length: 8 }, (_, index) =>
      makeSlot({ hora: `0${8 + index}:00`, nroCupo: 1 }),
    );
    render(<SlotList slots={slots} context={CONTEXT} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getByText('8 horarios · 8 cupos')).toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'Ver todos los horarios (2 más)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);

    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    expect(screen.getByRole('button', { name: 'Ver menos horarios' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('muestra el mensaje vacío cuando no hay horarios', () => {
    render(<SlotList slots={[]} />);
    expect(screen.getByText('Sin detalle de cupos.')).toBeInTheDocument();
  });
});
