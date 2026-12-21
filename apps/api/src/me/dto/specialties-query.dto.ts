import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

export class SpecialtiesQueryDto {
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  refresh?: boolean;
}
