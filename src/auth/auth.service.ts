import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { IdentidadService } from 'src/identidad/identidad.service';
import { User } from 'src/users/entities/user.entity';
import { UsersService } from 'src/users/users.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { UnionDto } from './dto/union.dto';
import { Role } from './enums/role.enum';

const CREDENCIALES = 'Email o contraseña incorrectos';

@Injectable()
export class AuthService {
  // Iguala el tiempo de respuesta cuando el email no existe.
  private readonly hashSenuelo = bcrypt.hashSync('sin-usuario', 10);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly identidad: IdentidadService,
  ) {}

  async register({ name, email, password }: RegisterDto) {
    await this.usersService.create({ name, email, password, role: Role.USER });
    return {
      message: `usuario ${email} creado correctamente`,
    };
  }

  async login({ email, password }: LoginDto) {
    if (!this.identidad.activa)
      return this.pase(await this.comprobar(email, password));

    const entrada = await this.identidad.entrar(email, password);
    if (entrada?.unida) {
      const user = await this.usersService.findParaSesion(entrada.usuario);
      if (user) return this.pase(user, entrada.sesion);
    }
    // Sin unir manda la clave de aquí: la identidad solo tiene una copia, que se
    // queda atrás si la clave cambia mientras está apagada.
    const user = await this.comprobar(email, password);
    if (entrada?.usuario === user.id) return this.pase(user, entrada.sesion);
    const nueva = await this.identidad.registrar({
      usuario: user.id,
      correo: user.email,
      nombre: user.name,
      clave: user.password,
    });
    if (!nueva)
      throw new ConflictException(
        'Tu cuenta está unida con StarboardSilver. Entra con el correo y la contraseña de allí.',
      );
    return this.pase(user, nueva.sesion);
  }

  /** Quien une demuestra las dos cuentas; que el correo sea el mismo no basta. */
  async unir(id: number, { clave, correo, claveStarboard }: UnionDto) {
    if (!(await this.usersService.esSuClave(id, clave)))
      throw new BadRequestException(
        'Tu contraseña de FinanceHom no es correcta.',
      );
    const { sesion } = await this.identidad.unir(id, correo, claveStarboard);
    const user = await this.usersService.findParaSesion(id);
    if (!user) throw new UnauthorizedException();
    return this.pase(user, sesion);
  }

  private async comprobar(email: string, password: string) {
    const user = await this.usersService.findOneByEmailWithPassword(email);
    const valida = await bcrypt.compare(
      password.trim(),
      user?.password ?? this.hashSenuelo,
    );
    if (!user || !valida) throw new UnauthorizedException(CREDENCIALES);
    return user;
  }

  private async pase(user: User, sesionComun?: string) {
    const token = await this.jwtService.signAsync({
      email: user.email,
      role: user.role,
      id: user.id,
      name: user.name,
      sesion: user.sesion,
      ...(sesionComun && { comun: sesionComun }),
    });
    return { token, email: user.email };
  }
}
