import { IsBoolean } from 'class-validator';

export class PatchWatchDto {
  @IsBoolean({ message: 'enabled debe ser true o false.' })
  enabled!: boolean;
}
