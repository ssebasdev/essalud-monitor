import {
  IsNotEmpty,
  IsObject,
  IsString,
  Length,
  Matches,
} from 'class-validator';

export class RegisterDto {
  @IsString()
  @Matches(/^\d{8}$/, { message: 'dni debe tener exactamente 8 dígitos.' })
  dni!: string;

  @IsString()
  @Length(8, 128, {
    message: 'password debe tener entre 8 y 128 caracteres.',
  })
  password!: string;

  @IsObject({ message: 'essaludLogin debe ser un objeto.' })
  @IsNotEmpty({ message: 'essaludLogin es obligatorio.' })
  essaludLogin!: Record<string, unknown>;
}
