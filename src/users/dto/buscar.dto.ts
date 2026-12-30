import { Recortado } from 'src/common/dto-comunes';
import { IsEmail } from 'class-validator';

export class BuscarDto {
  @Recortado()
  @IsEmail()
  email: string;
}
