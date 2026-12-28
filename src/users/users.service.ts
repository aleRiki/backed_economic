import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { Role } from 'src/auth/enums/role.enum';
import type { ActiveUserInterface } from 'src/common/interfaces/active-user.interface';
import { UpdateUserDto } from './dto/update-user.dto';
import { User } from './entities/user.entity';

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
    if (dto.email && dto.email !== user.email) {
      await this.assertEmailFree(dto.email);
      user.email = dto.email;
    }
    const role = dto.role ?? dto.rol;
    if (role && actor.role === Role.ADMIN) user.role = this.parseRole(role);

    const { id: userId, name, email } = user;
    await this.usersRepository.update(userId, {
      name,
      email,
      role: user.role,
      ...(dto.password && { password: await bcrypt.hash(dto.password, 10) }),
    });
    return { id: userId, name, email, role: user.role };
  }

  async remove(id: number, actor: ActiveUserInterface) {
    await this.findOne(id, actor);
    return this.usersRepository.softDelete(id);
  }

  /** Usuario no borrado, sin su clave. */
  findActive(id: number) {
    return this.usersRepository.findOneBy({ id });
  }

  findOneByEmailWithPassword(email: string) {
    return this.usersRepository.findOne({
      where: { email },
      select: ['id', 'name', 'email', 'password', 'role'],
    });
  }

  private async assertEmailFree(email: string) {
    if (await this.usersRepository.existsBy({ email })) {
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
