import {
  IsBoolean,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';

export class ResetPasswordDto {
  @IsOptional()
  @IsString({ message: 'newPassword debe ser un texto.' })
  @Length(8, 128, {
    message: 'newPassword debe tener entre 8 y 128 caracteres.',
  })
  newPassword?: string;

  @IsOptional()
  @IsBoolean({ message: 'generateTemporary debe ser un booleano.' })
  generateTemporary?: boolean;
}
