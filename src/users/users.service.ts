import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Raw, Repository } from 'typeorm';
import { Role } from 'src/auth/enums/role.enum';
import type { ActiveUserInterface } from 'src/common/interfaces/active-user.interface';
import { IdentidadService } from 'src/identidad/identidad.service';
import { Meta } from 'src/metas/entities/meta.entity';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { UpdateUserDto } from './dto/update-user.dto';
import { User } from './entities/user.entity';

const sinMayusculas = (email: string) =>
  Raw((columna) => `LOWER(${columna}) = LOWER(:email)`, { email });

interface NewUser {
  name: string;
  email: string;
  /** En texto plano: el servicio la cifra. */
  password: string;
  role: Role;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly identidad: IdentidadService,
  ) {}

  async create({ name, email, password, role }: NewUser) {
    await this.assertEmailFree(email);
    const user = await this.usersRepository.save({
      name,
      email,
      role,
      password: await bcrypt.hash(password, 10),
    });
    return { id: user.id, name, email, role };
  }

  /** Lo justo para elegir con quién compartir una cuenta o un presupuesto. */
  findAll() {
    return this.usersRepository.find({
      select: { id: true, name: true, email: true },
      order: { id: 'ASC' },
    });
  }

  async findOne(id: number, actor: ActiveUserInterface) {
    this.assertSelfOrAdmin(id, actor);
    const user = await this.findActive(id);
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return user;
  }

  async update(id: number, dto: UpdateUserDto, actor: ActiveUserInterface) {
    const user = await this.findOne(id, actor);
    if (dto.name) user.name = dto.name;
    // Reenviar el propio no lo cambia: pasarlo a minúsculas podría igualarlo al de
    // otra cuenta antigua que solo se distinga en eso.
    const cambiaEmail = dto.email && dto.email !== user.email.toLowerCase();
    if (dto.email && cambiaEmail) {
      await this.assertEmailFree(dto.email);
      user.email = dto.email;
    }
    const role = dto.role ?? dto.rol;
    if (role && actor.role === Role.ADMIN) user.role = this.parseRole(role);

    const { id: userId, name, email } = user;
    const password = dto.password && (await bcrypt.hash(dto.password, 10));
    // Antes que aquí: si la identidad no lo acepta, no cambia nada.
    if (dto.name || dto.email || password)
      await this.identidad.cambiar(userId, {
        ...(dto.name && { nombre: name }),
        ...(cambiaEmail && { correo: email }),
        ...(password && { clave: password }),
      });
    await this.usersRepository.update(userId, {
      name,
      email,
      role: user.role,
      ...(password && {
        password,
        sesion: () => 'sesion + 1',
      }),
    });
    return { id: userId, name, email, role: user.role };
  }

  async remove(id: number, actor: ActiveUserInterface) {
    await this.findOne(id, actor);
    await this.identidad.borrar(id);
    return this.usersRepository.manager.transaction(async (em) => {
      // Sin quien lo creó, lo compartido pasa a gestionarlo cualquier miembro.
      for (const recurso of [Presupuesto, Meta]) {
        await em.update(recurso, { creadorId: id }, { creadorId: null });
      }
      return em.softDelete(User, id);
    });
  }

  async esSuClave(id: number, clave: string): Promise<boolean> {
    const { password } = await this.usersRepository.findOneOrFail({
      where: { id },
      select: ['id', 'password'],
    });
    return bcrypt.compare(clave, password);
  }

  /** Usuario no borrado, sin su clave. */
  findActive(id: number) {
    return this.usersRepository.findOneBy({ id });
  }

  /** Lo que necesita el guard en cada petición. */
  findParaSesion(id: number) {
    return this.usersRepository.findOne({
      where: { id },
      select: ['id', 'name', 'email', 'role', 'sesion'],
    });
  }

  /**
   * Los registrados antes de guardar el correo en minúsculas pueden tener dos
   * cuentas que solo difieren en eso: gana la que coincide exactamente.
   */
  async findOneByEmailWithPassword(email: string) {
    const candidatos = await this.usersRepository.find({
      where: { email: sinMayusculas(email) },
      select: ['id', 'name', 'email', 'password', 'role', 'sesion'],
    });
    if (candidatos.length === 1) return candidatos[0];
    return candidatos.find((u) => u.email === email) ?? null;
  }

  private async assertEmailFree(email: string) {
    if (await this.usersRepository.existsBy({ email: sinMayusculas(email) })) {
      throw new BadRequestException('Email already exists');
    }
  }

  private assertSelfOrAdmin(id: number, actor: ActiveUserInterface) {
    if (actor.id !== id && actor.role !== Role.ADMIN) {
      throw new ForbiddenException('No puedes acceder a otro usuario');
    }
  }

  private parseRole(role: string): Role {
    const valor = role.trim().toLowerCase() as Role;
    if (!Object.values(Role).includes(valor)) {
      throw new BadRequestException('Rol no válido');
    }
    return valor;
  }
}
