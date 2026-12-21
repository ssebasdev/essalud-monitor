import { Transform } from 'class-transformer';
import { IsString, ValidateIf } from 'class-validator';

export class UpdateTelegramDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf((object: UpdateTelegramDto) => object.chatId !== null)
  @IsString({
    message: 'chatId debe ser un texto numérico o null para limpiar.',
  })
  chatId!: string | null;
}
