import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, In } from 'typeorm';

import { Presupuesto } from './entities/presupuesto.entity';
import { AccessService } from 'src/common/access/access.service';
import { centavos } from 'src/common/centavos';
import { conCreador, soloCreador } from 'src/common/access/solo-creador';
import { bloquear } from 'src/common/access/bloquear';
import { parteDe, registrarUso, usadoDe } from './uso';
import { User } from 'src/users/entities/user.entity';

import { CreatePresupuestoDto } from './dto/create-presupuesto.dto';
import { UpdatePresupuestoDto } from './dto/update-presupuesto.dto';
import { TransactionService } from 'src/transaction/transaction.service';
import { TransactionType } from 'src/transaction/enum/transaction-type.enum';
import { TransactionCategory } from 'src/transaction/enum/transaction-category.enum';

@Injectable()
export class PresupuestoService {
  constructor(
    @InjectRepository(Presupuesto)
    private readonly presupuestoRepository: Repository<Presupuesto>,
    private readonly access: AccessService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly transactionService: TransactionService,
  ) {}

  async create(dto: CreatePresupuestoDto, currentUser: User) {
    const card = await this.access.card(dto.cardId, currentUser.id);

    let users: User[] = [];
    if (dto.userIds && dto.userIds.length > 0) {
      users = await this.userRepository.find({
        where: { id: In(dto.userIds) },
      });
    }

    // Desde la base: `users` tiene cascade y guardaría los datos de la sesión.
    users.push(
      await this.userRepository.findOneByOrFail({ id: currentUser.id }),
    );

    const presupuesto = this.presupuestoRepository.create({
      name: dto.name,
      description: dto.description,
      presupuesto: dto.presupuesto,
      porcentajeCumplido: 0,
      card: card,
      users: users,
      creadorId: currentUser.id,
    });

    return this.presupuestoRepository.save(presupuesto);
  }

  async findAll(currentUser: User): Promise<Presupuesto[]> {
    return this.presupuestoRepository.find({
      relations: ['card', 'users', 'metas'],
      where: { users: { id: currentUser.id } },
      order: { id: 'DESC' },
    });
  }

  async findOne(
    id: number,
    currentUser: User,
    em: EntityManager = this.presupuestoRepository.manager,
  ): Promise<Presupuesto> {
    // El acceso va aparte: filtrar aquí por usuario cargaría solo a ese miembro
    // y, al guardar, los demás perderían el presupuesto.
    await this.access.presupuesto(id, currentUser.id, em);
    return em.findOneOrFail(Presupuesto, {
      where: { id },
      relations: ['card', 'users', 'metas'],
    });
  }

  async update(id: number, dto: UpdatePresupuestoDto, currentUser: User) {
    return this.presupuestoRepository.manager.transaction(async (em) => {
      await bloquear(em, Presupuesto, id);
      const presupuesto = await this.findOne(id, currentUser, em);
      const anterior = presupuesto.porcentajeCumplido;
      const usado = usadoDe(presupuesto);

      // Un miembro puede reenviar la tarjeta actual aunque no sea suya.
      if (dto.cardId && dto.cardId !== presupuesto.card?.id) {
        presupuesto.card = await this.access.card(
          dto.cardId,
          currentUser.id,
          em,
        );
      }

      if (dto.userIds) {
        presupuesto.users = await em.find(User, {
          where: { id: In(conCreador(presupuesto, dto.userIds)) },
        });
      }

      // Lo no enviado llega como `undefined`.
      const porcentaje = Math.round(dto.porcentajeCumplido ?? anterior);
      Object.assign(presupuesto, dto, {
        presupuesto: dto.presupuesto ?? presupuesto.presupuesto,
        name: dto.name ?? presupuesto.name,
        porcentajeCumplido: porcentaje,
      });

      // Reenviar el mismo porcentaje no es un avance.
      const objetivo =
        dto.usado ??
        (porcentaje === anterior ? usado : parteDe(presupuesto, porcentaje));
      // Bajarlo no devuelve dinero: si se admitiera, volver a subirlo cobraría dos veces.
      if (objetivo < usado) {
        throw new BadRequestException(
          'El progreso no puede bajar: ese dinero ya se descontó de la tarjeta.',
        );
      }
      if (objetivo > usado && objetivo > Number(presupuesto.presupuesto)) {
        throw new BadRequestException('El importe supera el presupuesto.');
      }
      registrarUso(presupuesto, objetivo);

      const amount = centavos(objetivo - usado);
      if (amount > 0 && presupuesto.card) {
        await this.transactionService.createForUser(
          {
            transactionType: TransactionType.WITHDRAW,
            amount,
            description: `Avance de presupuesto: ${presupuesto.name}`,
            cardId: presupuesto.card.id,
            category: TransactionCategory.OTHER_EXPENSE,
          },
          currentUser.id,
          em,
        );
      }

      return em.save(presupuesto);
    });
  }

  async remove(id: number, currentUser: User) {
    const presupuesto = await this.findOne(id, currentUser);
    soloCreador(presupuesto, currentUser.id);
    return this.presupuestoRepository.remove(presupuesto);
  }
}
