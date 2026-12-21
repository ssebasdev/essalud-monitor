import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CheckDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'watchId debe ser un texto.' })
  @IsNotEmpty({ message: 'watchId no puede estar vacío.' })
  watchId?: string;
}
