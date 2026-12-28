import { IsEnum, IsOptional, IsString } from 'class-validator';
import { Role } from 'src/auth/enums/role.enum';
import { Clave, Correo } from 'src/common/dto-comunes';

export class CreateUserDto {
  @IsString()
  name: string;

  @Correo()
  email: string;

  @IsEnum(Role)
  @IsOptional()
  rol?: Role;

  @Clave()
  password: string;
}
