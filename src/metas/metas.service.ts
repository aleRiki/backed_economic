import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';

import { Meta } from './entities/meta.entity';
import { User } from 'src/users/entities/user.entity';
import { CreateMetaDto } from './dto/create-meta.dto';
import { UpdateMetaDto } from './dto/update-meta.dto';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { Card } from 'src/card/entities/card.entity';
import { Account } from 'src/accounts/entities/account.entity';
import { AccessService } from 'src/common/access/access.service';
import { conCreador, soloCreador } from 'src/common/access/solo-creador';
import { bloquear } from 'src/common/access/bloquear';
import { centavos } from 'src/common/centavos';
import { parteDe, registrarUso, usadoDe } from 'src/presupuesto/uso';
import { TransactionService } from 'src/transaction/transaction.service';
import { TransactionType } from 'src/transaction/enum/transaction-type.enum';
import { TransactionCategory } from 'src/transaction/enum/transaction-category.enum';

/** Dinero que la meta ya movió: así ningún cambio de estado lo repite. */
function movidoDe(meta: Meta) {
  if (meta.movido !== null) return Number(meta.movido);
  if (meta.completed) return Number(meta.amount);
  return meta.type === 'ahorro' ? ahorroHasta(meta, meta.progreso) : 0;
}
const ahorroHasta = (meta: Meta, progreso: number) =>
  centavos((progreso / 100) * Number(meta.amount));

@Injectable()
export class MetasService {
  constructor(
    @InjectRepository(Meta)
    private readonly metaRepository: Repository<Meta>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly access: AccessService,
    private readonly transactionService: TransactionService,
  ) {}

  async create(dto: CreateMetaDto, userId: number) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    let presupuesto: Presupuesto | null = null;
    let card: Card | null = null;
    let account: Account | null = null;

    if (dto.type === 'gasto') {
      if (!dto.presupuestoId) {
        throw new BadRequestException(
          'presupuestoId es requerido para metas de gasto',
        );
      }
      presupuesto = await this.access.presupuesto(dto.presupuestoId, userId);
    } else if (dto.type === 'ahorro') {
      if (dto.cardId) {
        card = await this.access.card(dto.cardId, userId);
      }
      if (dto.accountId) {
        account = await this.access.account(dto.accountId, userId);
      }
      if (!card && !account) {
        throw new BadRequestException(
          'cardId o accountId es requerido para metas de ahorro',
        );
      }
    }

    const users =
      dto.userIds && dto.userIds.length > 0
        ? await this.userRepository.find({ where: { id: In(dto.userIds) } })
        : [];

    const meta = this.metaRepository.create();
    meta.name = dto.name;
    meta.description = dto.description ?? null;
    meta.type = dto.type;
    meta.amount = dto.amount;
    meta.presupuesto = presupuesto;
    meta.card = card;
    meta.account = account;
    meta.users = [user, ...users];
    meta.creadorId = userId;
    meta.fecha = dto.fecha ?? null;

    return this.metaRepository.save(meta);
  }

  async findAll(currentUser: User) {
    return this.metaRepository.find({
      relations: ['users', 'presupuesto', 'card', 'account'],
      where: { users: { id: currentUser.id } },
    });
  }

  async findOne(
    id: number,
    currentUser: User,
    em: EntityManager = this.metaRepository.manager,
  ) {
    // El acceso va aparte: filtrar por usuario en la carga dejaría fuera a los
    // demás miembros y, al guardar, perderían la meta.
    const esMiembro = await em.existsBy(Meta, {
      id,
      users: { id: currentUser.id },
    });
    if (!esMiembro) {
      throw new NotFoundException(
        `Meta con id ${id} no encontrada para este usuario`,
      );
    }
    return em.findOneOrFail(Meta, {
      where: { id },
      relations: [
        'users',
        'presupuesto',
        'presupuesto.card',
        'card',
        'account',
      ],
    });
  }

  /** Movimientos, presupuesto y meta se guardan juntos: si algo falla, nada cambia. */
  async update(id: number, dto: UpdateMetaDto, currentUser: User) {
    return this.metaRepository.manager.transaction(async (em) => {
      await bloquear(em, Meta, id);
      const meta = await this.findOne(id, currentUser, em);

      if (dto.type && dto.type !== meta.type) {
        if (dto.type === 'gasto' && !dto.presupuestoId && !meta.presupuesto) {
          throw new BadRequestException(
            'presupuestoId es requerido para metas de gasto',
          );
        }
        if (
          dto.type === 'ahorro' &&
          !dto.cardId &&
          !meta.card &&
          !dto.accountId &&
          !meta.account
        ) {
          throw new BadRequestException(
            'cardId o accountId es requerido para metas de ahorro',
          );
        }
      }

      // Reenviar el recurso que la meta ya tenía no es un cambio: un miembro puede
      // editarla aunque ese recurso sea de quien la compartió.
      if (dto.presupuestoId && dto.presupuestoId !== meta.presupuesto?.id) {
        meta.presupuesto = await this.access.presupuesto(
          dto.presupuestoId,
          currentUser.id,
          em,
        );
      }

      if (dto.cardId && dto.cardId !== meta.card?.id) {
        meta.card = await this.access.card(dto.cardId, currentUser.id, em);
      }

      if (dto.accountId && dto.accountId !== meta.account?.id) {
        meta.account = await this.access.account(
          dto.accountId,
          currentUser.id,
          em,
        );
      }

      // La columna es entera. Lo no enviado llega como `undefined` o `null`.
      const progreso = Math.round(dto.progreso ?? meta.progreso);
      const sigueCompletada = meta.completed && dto.completed !== false;

      let movido = movidoDe(meta);
      if (dto.type && dto.type !== meta.type) {
        // Lo ahorrado no cuenta como gastado, ni al revés. Las de gasto anteriores a
        // `movido` solo guardan el avance.
        if (movido > 0 || meta.progreso > 0) {
          throw new BadRequestException(
            'No se puede cambiar el tipo de una meta que ya movió dinero',
          );
        }
        meta.type = dto.type;
      }

      if (dto.completed === true && !meta.completed) {
        movido += await this.completar(meta, movido, currentUser.id, em);
      } else if (progreso > meta.progreso && !sigueCompletada) {
        movido += await this.avanzar(
          meta,
          progreso,
          movido,
          currentUser.id,
          em,
        );
      }

      Object.assign(meta, dto, { progreso, movido });

      if (dto.userIds) {
        meta.users = await em.find(User, {
          where: { id: In(conCreador(meta, dto.userIds)) },
        });
      }

      return em.save(meta);
    });
  }

  /** Devuelve lo que ha movido. */
  private async avanzar(
    meta: Meta,
    progreso: number,
    movido: number,
    userId: number,
    em: EntityManager,
  ): Promise<number> {
    const description = `Progreso de meta: ${meta.name}`;
    if (meta.type === 'gasto' && meta.presupuesto) {
      const presupuesto = await this.presupuestoDe(meta, userId, em);
      const objetivo = parteDe(presupuesto, progreso);
      const amount = centavos(objetivo - usadoDe(presupuesto));
      // Bajar el progreso no devuelve dinero, así que tampoco libera presupuesto.
      if (amount <= 0 || !presupuesto.card) return 0;
      await this.gastar(presupuesto.card.id, amount, description, userId, em);
      registrarUso(presupuesto, objetivo);
      meta.presupuesto = await em.save(presupuesto);
      return amount;
    }
    if (meta.type === 'ahorro') {
      const amount = centavos(ahorroHasta(meta, progreso) - movido);
      if (amount <= 0) return 0;
      await this.ahorrar(meta, amount, description, userId, em);
      return amount;
    }
    return 0;
  }

  /** Mueve lo que falta para llegar al importe de la meta y lo devuelve. */
  private async completar(
    meta: Meta,
    movido: number,
    userId: number,
    em: EntityManager,
  ): Promise<number> {
    const amount = Math.max(0, centavos(Number(meta.amount) - movido));
    if (meta.type === 'gasto' && meta.presupuesto) {
      const presupuesto = await this.presupuestoDe(meta, userId, em);
      if (!presupuesto.card) {
        throw new BadRequestException(
          'El presupuesto no tiene una tarjeta asociada',
        );
      }
      if (amount === 0) return 0;
      const usado = usadoDe(presupuesto);
      if (amount > centavos(Number(presupuesto.presupuesto) - usado)) {
        throw new BadRequestException(
          'Fondos insuficientes en el presupuesto para completar la meta',
        );
      }
      await this.gastar(
        presupuesto.card.id,
        amount,
        `Meta completada: ${meta.name}`,
        userId,
        em,
      );
      registrarUso(presupuesto, usado + amount);
      meta.presupuesto = await em.save(presupuesto);
      return amount;
    }
    if (meta.type === 'ahorro') {
      if (!meta.card && !meta.account) {
        throw new BadRequestException(
          'La meta de ahorro no tiene tarjeta o cuenta asociada',
        );
      }
      if (amount === 0) return 0;
      await this.ahorrar(
        meta,
        amount,
        `Meta de ahorro completada: ${meta.name}`,
        userId,
        em,
      );
      return amount;
    }
    return 0;
  }

  /** Estar en la meta no da acceso a su presupuesto. */
  private async presupuestoDe(meta: Meta, userId: number, em: EntityManager) {
    const id = meta.presupuesto!.id;
    await bloquear(em, Presupuesto, id);
    await this.access.presupuesto(id, userId, em);
    return em.findOneOrFail(Presupuesto, {
      where: { id },
      relations: ['card'],
    });
  }

  private gastar(
    cardId: number,
    amount: number,
    description: string,
    userId: number,
    em: EntityManager,
  ) {
    return this.transactionService.createForUser(
      {
        transactionType: TransactionType.WITHDRAW,
        category: TransactionCategory.OTHER_EXPENSE,
        amount,
        description,
        cardId,
      },
      userId,
      em,
    );
  }

  private async ahorrar(
    meta: Meta,
    amount: number,
    description: string,
    userId: number,
    em: EntityManager,
  ) {
    const card =
      meta.card ??
      (meta.account &&
        (await em.findOne(Card, {
          where: { account: { id: meta.account.id } },
          order: { id: 'ASC' },
        })));
    if (!card) {
      throw new BadRequestException(
        'La cuenta no tiene tarjetas asociadas para depositar',
      );
    }
    return this.transactionService.createForUser(
      {
        transactionType: TransactionType.DEPOSIT,
        category: TransactionCategory.OTHER_INCOME,
        amount,
        description,
        cardId: card.id,
      },
      userId,
      em,
    );
  }

  async remove(id: number, currentUser: User) {
    const meta = await this.findOne(id, currentUser);
    soloCreador(meta, currentUser.id);
    return this.metaRepository.manager.transaction(async (em) => {
      // `remove` solo suelta a los miembros cargados, y los dados de baja no lo están.
      await em
        .createQueryBuilder()
        .delete()
        .from('user_metas')
        .where('meta_id = :id', { id })
        .execute();
      return em.remove(meta);
    });
  }
}
