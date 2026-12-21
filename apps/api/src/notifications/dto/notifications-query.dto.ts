import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  Max,
  Min,
} from 'class-validator';

export class NotificationsQueryDto {
  @Type(() => Number)
  @IsInt({ message: 'page debe ser un entero mayor o igual a 1.' })
  @Min(1, { message: 'page debe ser un entero mayor o igual a 1.' })
  page: number = 1;

  @Type(() => Number)
  @IsInt({ message: 'pageSize debe ser un entero entre 1 y 100.' })
  @Min(1, { message: 'pageSize debe ser un entero entre 1 y 100.' })
  @Max(100, { message: 'pageSize debe ser un entero entre 1 y 100.' })
  pageSize: number = 20;

  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined) {
      return false;
    }
    if (value === true || value === 'true') {
      return true;
    }
    if (value === false || value === 'false') {
      return false;
    }
    return value;
  })
  @IsBoolean({ message: 'unreadOnly debe ser true o false.' })
  unreadOnly: boolean = false;
}
