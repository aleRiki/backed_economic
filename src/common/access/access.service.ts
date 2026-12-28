import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Account } from 'src/accounts/entities/account.entity';
import { Card } from 'src/card/entities/card.entity';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';

/**
 * Carga un recurso solo si el usuario es su dueño o miembro. Lo ajeno responde
 * igual que lo inexistente, para no revelar qué ids existen. Dentro de una
 * transacción hay que pasar su `em`, para no pedir otra conexión.
 */
@Injectable()
export class AccessService {
  constructor(
    @InjectRepository(Card) private readonly cards: Repository<Card>,
    @InjectRepository(Account) private readonly accounts: Repository<Account>,
    @InjectRepository(Presupuesto)
    private readonly presupuestos: Repository<Presupuesto>,
  ) {}

  async card(
    id: number,
    userId: number,
    em: EntityManager = this.cards.manager,
  ): Promise<Card> {
    const card = await em.findOne(Card, {
      where: [
        { id, account: { owner: { id: userId } } },
        { id, account: { users: { id: userId } } },
      ],
      relations: { account: true },
    });
    if (!card) throw new NotFoundException('Tarjeta no encontrada');
    return card;
  }

  async account(
    id: number,
    userId: number,
    em: EntityManager = this.accounts.manager,
  ): Promise<Account> {
    const account = await em.findOne(Account, {
      where: [
        { id, owner: { id: userId } },
        { id, users: { id: userId } },
      ],
    });
    if (!account) throw new NotFoundException('Cuenta no encontrada');
    return account;
  }

  async presupuesto(
    id: number,
    userId: number,
    em: EntityManager = this.presupuestos.manager,
  ): Promise<Presupuesto> {
    const presupuesto = await em.findOne(Presupuesto, {
      where: { id, users: { id: userId } },
    });
    if (!presupuesto) throw new NotFoundException('Presupuesto no encontrado');
    return presupuesto;
  }
}
