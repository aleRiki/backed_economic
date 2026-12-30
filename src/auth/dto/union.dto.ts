import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Recortado } from 'src/common/dto-comunes';

export class UnionDto {
  /** La de economic, recortada como en el login. */
  @Recortado()
  @IsString()
  @IsNotEmpty()
  clave: string;

  @Recortado()
  @IsEmail()
  correo: string;

  /** Tal cual: StarboardSilver no recorta las suyas. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  claveStarboard: string;
}
