import { Recortado } from 'src/common/dto-comunes';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @Recortado()
  @IsEmail()
  email: string;

  /** Tal cual: StarboardSilver no recorta las suyas; la de aquí se recorta al comparar. */
  @IsString()
  @MinLength(6)
  @MaxLength(200)
  password: string;
}
