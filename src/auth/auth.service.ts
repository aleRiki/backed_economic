import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from 'src/users/users.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { Role } from './enums/role.enum';

@Injectable()
export class AuthService {
  // Iguala el tiempo de respuesta cuando el email no existe.
  private readonly hashSenuelo = bcrypt.hashSync('sin-usuario', 10);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  async register({ name, email, password }: RegisterDto) {
    await this.usersService.create({ name, email, password, role: Role.USER });
    return {
      message: `usuario ${email} creado correctamente`,
    };
  }

  async login({ email, password }: LoginDto) {
    const user = await this.usersService.findOneByEmailWithPassword(email);
    const valida = await bcrypt.compare(
      password,
      user?.password ?? this.hashSenuelo,
    );
    if (!user || !valida) {
      throw new UnauthorizedException('Email o contraseña incorrectos');
    }

    const token = await this.jwtService.signAsync({
      email: user.email,
      role: user.role,
      id: user.id,
      name: user.name,
      sesion: user.sesion,
    });
    return { token, email: user.email };
  }
}
