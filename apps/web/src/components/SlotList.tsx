import { useState } from 'react';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import {
  IconCalendar,
  IconChevronDown,
  IconChevronRight,
  IconDocument,
  IconHospital,
} from '@/components/Icons';
import { cx } from '@/lib/cx';
import {
  pluralizeCupos,
  slotDateLabel,
  slotDateRelativeTag,
  slotText,
  slotTurnoLabel,
} from '@/lib/monitoring';
import type { Slot } from '@/types/api';

const DEFAULT_VISIBLE_SLOTS = 6;

const textCollator = new Intl.Collator('es-PE', { sensitivity: 'base' });

function sameText(a: string | null, b: string | null | undefined): boolean {
  const left = slotText(a);
  const right = slotText(b);
  return left !== null && right !== null && textCollator.compare(left, right) === 0;
}

export interface SlotContext {
  desServicioHosp?: string | null;
  desActHosp?: string | null;
  desSubActHosp?: string | null;
}

export function SlotCard({ slot, context }: { slot: Slot; context?: SlotContext }) {
  const service = slotText(slot.desServHosp);
  const activity = slotText(slot.desActHosp);
  const subActivity = slotText(slot.desSubActHosp);
  const professional = slotText(slot.apeNomProf);
  const office = slotText(slot.consultorio);
  const progServir = slotText(slot.progServir);
  const hora = slotText(slot.hora);
  const turno = slotTurnoLabel(slot);

  const extraService =
    service !== null && !sameText(service, context?.desServicioHosp) ? service : null;
  const extraActivity =
    activity !== null && !sameText(activity, context?.desActHosp) ? activity : null;
  const extraSubActivity =
    subActivity !== null &&
    !sameText(subActivity, context?.desSubActHosp) &&
    !sameText(subActivity, activity)
      ? subActivity
      : null;
  const showProgram = progServir !== null && !/^0+$/.test(progServir);

  return (
    <li className="slot-card">
      <div className="slot-card__time">
        <span className="slot-card__hora">{hora ?? 'Hora no indicada'}</span>
        {turno !== null && <span className="slot-card__turno">Turno {turno}</span>}
      </div>

      <div className="slot-card__main">
        <p className="slot-card__prof">{professional ?? 'Profesional no indicado'}</p>
        {(office !== null ||
          showProgram ||
          extraService !== null ||
          extraActivity !== null ||
          extraSubActivity !== null) && (
          <p className="slot-card__meta">
            {office !== null && (
              <span className="slot-card__meta-item" title="Consultorio">
                <IconHospital size={13} aria-hidden="true" />
                <span>{office}</span>
              </span>
            )}
            {showProgram && (
              <span className="slot-card__meta-item" title="Programa">
                <IconDocument size={13} aria-hidden="true" />
                <span>
                  <span className="slot-card__meta-label">Programa</span> {progServir}
                </span>
              </span>
            )}
            {extraService !== null && (
              <span className="slot-card__meta-item">
                <span className="slot-card__meta-label">Servicio</span>
                <span>{extraService}</span>
              </span>
            )}
            {extraActivity !== null && (
              <span className="slot-card__meta-item">
                <span className="slot-card__meta-label">Actividad</span>
                <span>{extraActivity}</span>
              </span>
            )}
            {extraSubActivity !== null && (
              <span className="slot-card__meta-item">
                <span className="slot-card__meta-label">Subactividad</span>
                <span>{extraSubActivity}</span>
              </span>
            )}
          </p>
        )}
      </div>

      <div className="slot-card__cupos">
        <Badge tone="accent">{pluralizeCupos(slot.nroCupo)}</Badge>
      </div>
    </li>
  );
}

interface SlotGroup {
  key: string;
  label: string;
  relativeTag: 'Hoy' | 'Mañana' | null;
  slots: Slot[];
  slotCount: number;
  totalCupos: number;
}

function groupSlotsByDate(slots: Slot[]): SlotGroup[] {
  const groups = new Map<string, SlotGroup>();
  for (const slot of slots) {
    const key = slot.fechaCitaProg?.trim() || '__sin_fecha__';
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        key,
        label: slotDateLabel(slot.fechaCitaProg),
        relativeTag: slotDateRelativeTag(slot.fechaCitaProg),
        slots: [],
        slotCount: 0,
        totalCupos: 0,
      };
      groups.set(key, group);
    }
    group.slots.push(slot);
    group.slotCount += 1;
    group.totalCupos += slot.nroCupo;
  }
  return [...groups.values()];
}

interface SlotListProps {
  slots: Slot[];
  context?: SlotContext;
  emptyMessage?: string;
  className?: string;
  /** Cantidad de horarios visibles antes de plegar la lista. */
  initialLimit?: number;
}

export function SlotList({
  slots,
  context,
  emptyMessage = 'Sin detalle de cupos.',
  className,
  initialLimit = DEFAULT_VISIBLE_SLOTS,
}: SlotListProps) {
  const [expanded, setExpanded] = useState(false);

  if (slots.length === 0) {
    return <p className="muted-text">{emptyMessage}</p>;
  }

  const limit = Math.max(1, initialLimit);
  const isCollapsible = slots.length > limit;
  let remaining = !isCollapsible || expanded ? slots.length : limit;
  const groups = groupSlotsByDate(slots)
    .map((group) => {
      const visibleCount = Math.min(group.slots.length, Math.max(0, remaining));
      remaining -= visibleCount;
      return { ...group, slots: group.slots.slice(0, visibleCount) };
    })
    .filter((group) => group.slots.length > 0);
  const hiddenCount = slots.length - limit;

  return (
    <div className={cx('slot-groups', className)}>
      {groups.map((group) => (
        <section className="slot-day" key={group.key} aria-label={`Horarios del ${group.label}`}>
          <header className="slot-day__header">
            <h5 className="slot-day__title">
              <IconCalendar size={14} className="slot-day__icon" aria-hidden="true" />
              <span>{group.label}</span>
              {group.relativeTag !== null && (
                <Badge tone={group.relativeTag === 'Hoy' ? 'success' : 'accent'}>
                  {group.relativeTag}
                </Badge>
              )}
            </h5>
            <span className="slot-day__meta">
              {group.slotCount} {group.slotCount === 1 ? 'horario' : 'horarios'} ·{' '}
              {pluralizeCupos(group.totalCupos)}
            </span>
          </header>
          <ul className="slot-list">
            {group.slots.map((slot, index) => (
              <SlotCard
                key={`${slot.fechaCitaProg ?? ''}-${slot.hora ?? ''}-${slot.codProgAsis ?? ''}-${index}`}
                slot={slot}
                context={context}
              />
            ))}
          </ul>
        </section>
      ))}

      {isCollapsible && (
        <Button
          variant="secondary"
          size="sm"
          className="slot-groups__toggle"
          icon={
            expanded ? (
              <IconChevronDown size={15} aria-hidden="true" />
            ) : (
              <IconChevronRight size={15} aria-hidden="true" />
            )
          }
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded
            ? 'Ver menos horarios'
            : `Ver todos los horarios (${hiddenCount} más)`}
        </Button>
      )}
    </div>
  );
}
