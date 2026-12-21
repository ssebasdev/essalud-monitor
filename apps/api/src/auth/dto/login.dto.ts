import { IsNotEmpty, IsString, Matches } from 'class-validator';

export class LoginDto {
  @IsString()
  @Matches(/^\d{8}$/, { message: 'dni debe tener exactamente 8 dígitos.' })
  dni!: string;

  @IsString()
  @IsNotEmpty({ message: 'password no puede estar vacío.' })
  password!: string;
}
