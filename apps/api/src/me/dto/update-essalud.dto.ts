import { IsObject } from 'class-validator';

export class UpdateEssaludDto {
  @IsObject({ message: 'essaludLogin debe ser un objeto.' })
  essaludLogin!: Record<string, unknown>;
}
