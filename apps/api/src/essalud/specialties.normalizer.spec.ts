import { normalizeSpecialties } from './specialties.normalizer';

describe('normalizeSpecialties (unit)', () => {
  it('normaliza servicios y actividades con turnos fijos 0..3', () => {
    const result = normalizeSpecialties({
      codError: 0,
      vDataItem: {
        dataParmServicioHosp: [
          {
            codServicioHosp: 'S1',
            desServicioHosp: 'Servicio Uno',
            vdataActSubAct: [
              {
                codActSubAct: 'A1',
                desActHosp: 'Actividad 1',
                desSubActHosp: 'Sub 1',
              },
              {
                codActSubAct: 'A1',
                desActHosp: 'Duplicada',
                desSubActHosp: 'Duplicada',
              },
              { codActSubAct: '', desActHosp: 'Vacía', desSubActHosp: 'Vacía' },
            ],
          },
          {
            codServicioHosp: 'S2',
            desServicioHosp: 'Servicio Dos',
            vDataActSubAct: [
              { codActSubAct: 'A2', desActHosp: 'Act 2', desSubActHosp: 'Sub 2' },
            ],
          },
          {
            codServicioHosp: 'S1',
            desServicioHosp: 'Duplicado',
            vdataActSubAct: [],
          },
          { codServicioHosp: '  ', desServicioHosp: 'Sin código' },
        ],
      },
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      codServicioHosp: 'S1',
      desServicioHosp: 'Servicio Uno',
      activities: [
        {
          codActSubAct: 'A1',
          desActHosp: 'Actividad 1',
          desSubActHosp: 'Sub 1',
          shifts: [
            { codTurnoDeseado: '0', desTurnoDeseado: 'Cualquier turno' },
            { codTurnoDeseado: '1', desTurnoDeseado: 'Mañana' },
            { codTurnoDeseado: '2', desTurnoDeseado: 'Tarde' },
            { codTurnoDeseado: '3', desTurnoDeseado: 'Noche' },
          ],
        },
      ],
    });
    expect(result[1].activities[0].codActSubAct).toBe('A2');
  });

  it('tolera vDataItem y listas nulas o ausentes', () => {
    expect(normalizeSpecialties({ codError: 0, vDataItem: null })).toEqual([]);
    expect(normalizeSpecialties({})).toEqual([]);
    expect(normalizeSpecialties(null)).toEqual([]);
    expect(
      normalizeSpecialties({
        vDataItem: { dataParmServicioHosp: null },
      }),
    ).toEqual([]);
  });
});
