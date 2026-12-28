import { OmitType, PartialType } from '@nestjs/mapped-types';
import { IsOptional, IsString } from 'class-validator';
import { Recortado } from 'src/common/dto-comunes';
import { CreateUserDto } from './create-user.dto';

export class UpdateUserDto extends PartialType(
  OmitType(CreateUserDto, ['rol'] as const),
) {
  // La app envía `role` como texto libre. Solo lo aplica un administrador, y es
  // el servicio quien comprueba entonces que el valor exista.
  @IsString()
  @IsOptional()
  role?: string;

  @IsString()
  @IsOptional()
  rol?: string;

  /** Obligatoria para cambiar la clave o el correo propios. Se recorta como en el login. */
  @Recortado()
  @IsString()
  @IsOptional()
  passwordActual?: string;
}
