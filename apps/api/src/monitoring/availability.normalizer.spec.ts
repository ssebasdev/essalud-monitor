import { createHash } from 'node:crypto';
import { normalizeAvailability } from './availability.normalizer';

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

const SAMPLE_RESPONSE = {
  codError: 0,
  desError: '',
  vDataItem: [
    {
      codRel: 'REL-1',
      codActividad: 'ACT-1',
      codSubActividad: 'SUB-1',
      codProgAsis: 'PROG-1',
      consultorio: 'C-101',
      fechaCitaProg: '2026-02-10',
      turnoIni: '08:00',
      turnoFin: '12:00',
      vCupoDisp: [
        { hora: '08:30', nroCupo: 1 },
        { hora: '09:00', nroCupo: 2 },
      ],
    },
  ],
  vDataProfAsis: [
    {
      codRel: 'REL-1',
      apeNomProf: 'DRA. PEREZ GARCIA',
      desServHosp: 'Cardiología',
      desActHosp: 'Consulta Externa',
      desSubActHosp: 'Primera Vez',
      progServir: 'PROG-ABC',
    },
  ],
};

describe('normalizeAvailability (normalizador de disponibilidad)', () => {
  it('normaliza la respuesta real de ejemplo con datos de vDataProfAsis', () => {
    const result = normalizeAvailability(SAMPLE_RESPONSE);

    expect(result.totalCupos).toBe(3);
    expect(result.slots).toHaveLength(2);
    expect(result.signature).toBe(sha256(JSON.stringify(result.slots)));

    expect(result.slots[0]).toEqual({
      codRel: 'REL-1',
      apeNomProf: 'DRA. PEREZ GARCIA',
      desServHosp: 'Cardiología',
      desActHosp: 'Consulta Externa',
      desSubActHosp: 'Primera Vez',
      progServir: 'PROG-ABC',
      codActividad: 'ACT-1',
      codSubActividad: 'SUB-1',
      codProgAsis: 'PROG-1',
      consultorio: 'C-101',
      fechaCitaProg: '2026-02-10',
      turnoIni: '08:00',
      turnoFin: '12:00',
      hora: '08:30',
      nroCupo: 1,
    });
    expect(result.slots[1].hora).toBe('09:00');
    expect(result.slots[1].nroCupo).toBe(2);
  });

  it('devuelve sin disponibilidad cuando no hay cupos o listas nulas/ausentes', () => {
    expect(normalizeAvailability({ codError: 0 })).toEqual({
      slots: [],
      totalCupos: 0,
      signature: null,
    });
    expect(
      normalizeAvailability({
        codError: 0,
        vDataItem: null,
        vDataProfAsis: null,
      }),
    ).toEqual({ slots: [], totalCupos: 0, signature: null });
    expect(
      normalizeAvailability({
        codError: 0,
        vDataItem: [{ codRel: 'REL-1', vCupoDisp: null }],
      }),
    ).toEqual({ slots: [], totalCupos: 0, signature: null });
    expect(
      normalizeAvailability({
        codError: 0,
        vDataItem: [{ codRel: 'REL-1', vCupoDisp: [] }],
      }),
    ).toEqual({ slots: [], totalCupos: 0, signature: null });
  });

  it('ignora cupos con nroCupo <= 0 o inválidos y acepta strings numéricas', () => {
    const result = normalizeAvailability({
      codError: 0,
      vDataItem: [
        {
          codRel: 'REL-1',
          vCupoDisp: [
            { hora: '08:00', nroCupo: 0 },
            { hora: '08:10', nroCupo: -2 },
            { hora: '08:20', nroCupo: 'abc' },
            { hora: '08:30', nroCupo: 1.5 },
            { hora: '08:40', nroCupo: null },
            { hora: '09:00', nroCupo: '3' },
          ],
        },
      ],
    });

    expect(result.slots).toHaveLength(1);
    expect(result.slots[0].hora).toBe('09:00');
    expect(result.slots[0].nroCupo).toBe(3);
    expect(result.totalCupos).toBe(3);
  });

  it('usa progServir y descripciones del item o fallback del watch', () => {
    const result = normalizeAvailability(
      {
        codError: 0,
        vDataItem: [
          {
            codRel: 'REL-X',
            desServHosp: 'Servicio Item',
            vCupoDisp: [{ hora: '10:00', nroCupo: 1 }],
          },
        ],
        vDataProfAsis: [
          {
            codRel: 'REL-X',
            apeNomProf: 'DR. ITEM',
            desActHosp: 'Actividad Prof',
            desSubActHosp: 'Sub Prof',
            progServir: 'PROG-X',
          },
        ],
      },
      {
        desServicioHosp: 'Servicio Fallback',
        desActHosp: 'Actividad Fallback',
        desSubActHosp: 'Sub Fallback',
      },
    );

    expect(result.slots[0]).toMatchObject({
      codRel: 'REL-X',
      apeNomProf: 'DR. ITEM',
      desServHosp: 'Servicio Item',
      desActHosp: 'Actividad Prof',
      desSubActHosp: 'Sub Prof',
      progServir: 'PROG-X',
    });

    const fallbackOnly = normalizeAvailability(
      {
        codError: 0,
        vDataItem: [
          { codRel: 'NO-PROF', vCupoDisp: [{ hora: '11:00', nroCupo: 2 }] },
        ],
      },
      {
        desServicioHosp: 'Servicio Fallback',
        desActHosp: 'Actividad Fallback',
        desSubActHosp: 'Sub Fallback',
      },
    );
    expect(fallbackOnly.slots[0]).toMatchObject({
      desServHosp: 'Servicio Fallback',
      desActHosp: 'Actividad Fallback',
      desSubActHosp: 'Sub Fallback',
      apeNomProf: null,
      progServir: null,
    });
  });

  it('genera una firma estable e independiente del orden de entrada', () => {
    const first = normalizeAvailability(SAMPLE_RESPONSE);
    const reversed = normalizeAvailability({
      codError: 0,
      vDataItem: [
        {
          ...SAMPLE_RESPONSE.vDataItem[0],
          vCupoDisp: [...SAMPLE_RESPONSE.vDataItem[0].vCupoDisp].reverse(),
        },
      ],
      vDataProfAsis: SAMPLE_RESPONSE.vDataProfAsis,
    });
    const duplicatedRun = normalizeAvailability(SAMPLE_RESPONSE);

    expect(first.signature).toBe(reversed.signature);
    expect(first.signature).toBe(duplicatedRun.signature);
    expect(first.signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it('cambia la firma al cambiar cupos, horario, fecha, profesional o consultorio', () => {
    const base = normalizeAvailability(SAMPLE_RESPONSE).signature;

    const changedCupo = normalizeAvailability({
      ...SAMPLE_RESPONSE,
      vDataItem: [
        {
          ...SAMPLE_RESPONSE.vDataItem[0],
          vCupoDisp: [{ hora: '08:30', nroCupo: 4 }],
        },
      ],
    }).signature;
    const changedHora = normalizeAvailability({
      ...SAMPLE_RESPONSE,
      vDataItem: [
        {
          ...SAMPLE_RESPONSE.vDataItem[0],
          vCupoDisp: [{ hora: '08:45', nroCupo: 1 }],
        },
      ],
    }).signature;
    const changedFecha = normalizeAvailability({
      ...SAMPLE_RESPONSE,
      vDataItem: [
        {
          ...SAMPLE_RESPONSE.vDataItem[0],
          fechaCitaProg: '2026-02-11',
        },
      ],
    }).signature;
    const changedProf = normalizeAvailability({
      ...SAMPLE_RESPONSE,
      vDataProfAsis: [
        {
          ...SAMPLE_RESPONSE.vDataProfAsis[0],
          apeNomProf: 'DR. OTRO',
        },
      ],
    }).signature;
    const changedConsultorio = normalizeAvailability({
      ...SAMPLE_RESPONSE,
      vDataItem: [
        {
          ...SAMPLE_RESPONSE.vDataItem[0],
          consultorio: 'C-202',
        },
      ],
    }).signature;

    for (const signature of [
      changedCupo,
      changedHora,
      changedFecha,
      changedProf,
      changedConsultorio,
    ]) {
      expect(signature).not.toBe(base);
      expect(signature).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
