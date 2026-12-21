import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import type { ShiftCode } from '../monitoring.types';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateWatchDto {
  @Transform(trimString)
  @IsString({ message: 'codServicioHosp debe ser un texto.' })
  @IsNotEmpty({ message: 'codServicioHosp es obligatorio.' })
  @MaxLength(100)
  codServicioHosp!: string;

  @Transform(trimString)
  @IsString({ message: 'codActSubAct debe ser un texto.' })
  @IsNotEmpty({ message: 'codActSubAct es obligatorio.' })
  @MaxLength(100)
  codActSubAct!: string;

  @Transform(trimString)
  @IsString({ message: 'codTurnoDeseado debe ser un texto.' })
  @IsIn(['0', '1', '2', '3'], {
    message: 'codTurnoDeseado debe ser uno de: 0, 1, 2, 3.',
  })
  codTurnoDeseado!: ShiftCode;
}
