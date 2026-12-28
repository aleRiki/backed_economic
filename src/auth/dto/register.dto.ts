import { IsOptional, IsString, MinLength } from 'class-validator';
import { Clave, Correo } from 'src/common/dto-comunes';

export class RegisterDto {
  @IsString()
  @MinLength(1)
  name: string;

  @Correo()
  email: string;

  /** La web y la app lo envían; se acepta por compatibilidad y se ignora. */
  @IsString()
  @IsOptional()
  rol?: string;

  @Clave()
  password: string;
}
