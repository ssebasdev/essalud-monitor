import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class SchedulesQueryDto {
  @Type(() => Number)
  @IsInt({ message: 'page debe ser un entero mayor o igual a 1.' })
  @Min(1, { message: 'page debe ser un entero mayor o igual a 1.' })
  page: number = 1;

  @Type(() => Number)
  @IsInt({ message: 'pageSize debe ser un entero entre 1 y 100.' })
  @Min(1, { message: 'pageSize debe ser un entero entre 1 y 100.' })
  @Max(100, { message: 'pageSize debe ser un entero entre 1 y 100.' })
  pageSize: number = 20;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'watchId debe ser un texto.' })
  @IsNotEmpty({ message: 'watchId no puede estar vacío.' })
  watchId?: string;
}
