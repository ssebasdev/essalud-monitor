import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AdminUsersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page debe ser un entero mayor o igual a 1.' })
  @Min(1, { message: 'page debe ser un entero mayor o igual a 1.' })
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'pageSize debe ser un entero entre 1 y 100.' })
  @Min(1, { message: 'pageSize debe ser un entero entre 1 y 100.' })
  @Max(100, { message: 'pageSize debe ser un entero entre 1 y 100.' })
  pageSize: number = 20;
}
