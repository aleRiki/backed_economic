import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Account } from 'src/accounts/entities/account.entity';
import { Card } from 'src/card/entities/card.entity';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';

/**
 * Carga un recurso solo si el usuario es su dueño o miembro. Lo ajeno responde
 * igual que lo inexistente, para no revelar qué ids existen.
 */
@Injectable()
export class AccessService {
  constructor(
    @InjectRepository(Card) private readonly cards: Repository<Card>,
    @InjectRepository(Account) private readonly accounts: Repository<Account>,
    @InjectRepository(Presupuesto)
    private readonly presupuestos: Repository<Presupuesto>,
  ) {}

  async card(id: number, userId: number): Promise<Card> {
    const card = await this.cards.findOne({
      where: [
        { id, account: { owner: { id: userId } } },
        { id, account: { users: { id: userId } } },
      ],
      relations: { account: true },
    });
    if (!card) throw new NotFoundException('Tarjeta no encontrada');
    return card;
  }

  async account(id: number, userId: number): Promise<Account> {
    const account = await this.accounts.findOne({
      where: [
        { id, owner: { id: userId } },
        { id, users: { id: userId } },
      ],
    });
    if (!account) throw new NotFoundException('Cuenta no encontrada');
    return account;
  }

  async presupuesto(id: number, userId: number): Promise<Presupuesto> {
    const presupuesto = await this.presupuestos.findOne({
      where: { id, users: { id: userId } },
    });
    if (!presupuesto) throw new NotFoundException('Presupuesto no encontrado');
    return presupuesto;
  }
}
