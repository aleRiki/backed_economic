import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsStrongPassword,
} from 'class-validator';
import { Role } from 'src/auth/enums/role.enum';

export class CreateUserDto {
  @IsString()
  name: string;

  @IsEmail()
  email: string;

  @IsEnum(Role)
  @IsOptional()
  rol?: Role;

  // Mismo recorte que el login, o una clave con espacios no serviría.
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsStrongPassword()
  password: string;
}
