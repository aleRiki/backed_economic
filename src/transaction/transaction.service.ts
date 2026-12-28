import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { Transaction } from './entities/transaction.entity';
import { Card } from 'src/card/entities/card.entity';
import { Account } from 'src/accounts/entities/account.entity';
import { AccessService } from 'src/common/access/access.service';
import { IMPORTE_MAXIMO } from 'src/common/dto-comunes';
import { centavos } from 'src/common/centavos';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransactionType } from './enum/transaction-type.enum';

@Injectable()
export class TransactionService {
  constructor(
    @InjectRepository(Transaction)
    private transactionRepository: Repository<Transaction>,
    @InjectRepository(Card)
    private cardRepository: Repository<Card>,
    @InjectRepository(Account)
    private accountRepository: Repository<Account>,
    private readonly access: AccessService,
  ) {}

  /**
   * Única forma de mover dinero: exige acceso a la tarjeta y no deja gastar más
   * de lo que hay. Bloquea tarjeta y cuenta para que dos gastos a la vez no usen
   * el mismo saldo. Con `em` se suma a la transacción de quien llama.
   */
  async createForUser(
    dto: CreateTransactionDto,
    userId: number,
    em: EntityManager = this.transactionRepository.manager,
  ) {
    return em.transaction(async (tx) => {
      await this.access.card(dto.cardId, userId, tx);
      const card = await tx
        .createQueryBuilder(Card, 'card')
        .innerJoinAndSelect('card.account', 'account')
        .where('card.id = :id', { id: dto.cardId })
        .setLock('pessimistic_write')
        .getOne();
      if (!card) throw new NotFoundException('Tarjeta no encontrada');

      const { transactionType, category, description } = dto;
      const amount = centavos(dto.amount);
      if (transactionType === TransactionType.WITHDRAW) {
        const disponible = Math.min(
          Number(card.balance),
          Number(card.account.balance),
        );
        if (amount > disponible) {
          throw new BadRequestException('Insufficient funds on the card.');
        }
      }
      const cambio =
        transactionType === TransactionType.DEPOSIT ? amount : -amount;
      card.balance = centavos(Number(card.balance) + cambio);
      card.account.balance = centavos(Number(card.account.balance) + cambio);
      if (Math.max(card.balance, card.account.balance) > IMPORTE_MAXIMO) {
        throw new BadRequestException('El saldo superaría el máximo admitido.');
      }

      await tx.update(Card, card.id, { balance: card.balance });
      await tx.update(Account, card.account.id, {
        balance: card.account.balance,
      });
      const transaction = await tx.save(
        tx.create(Transaction, {
          transactionType,
          category,
          amount,
          description,
          card,
        }),
      );

      return {
        message: 'Transaction processed successfully',
        transaction,
        updatedCardBalance: card.balance,
        updatedAccountBalance: card.account.balance,
      };
    });
  }

  // --------------------------------------------------------------------------------------------------
  // Métodos de Consulta
  // --------------------------------------------------------------------------------------------------

  /**
   * Busca todas las transacciones asociadas a un usuario específico a través de la relación Tarjeta -> Cuenta.
   */
  async findAllForUser(userId: number) {
    const accounts = await this.accountRepository.find({
      where: [{ owner: { id: userId } }, { users: { id: userId } }],
    });
    const accountIds = accounts.map((a) => a.id);
    if (accountIds.length === 0) return [];

    const cards = await this.cardRepository.find({
      where: { account: { id: In(accountIds) } },
    });
    const cardIds = cards.map((c) => c.id);
    if (cardIds.length === 0) return [];

    return this.transactionRepository.find({
      where: { card: { id: In(cardIds) } },
      relations: ['card', 'card.account'],
      order: { createAt: 'DESC' },
      take: 50,
    });
  }

  async findOneForUser(id: number, userId: number) {
    const transaction = await this.transactionRepository.findOne({
      where: [
        { id, card: { account: { owner: { id: userId } } } },
        { id, card: { account: { users: { id: userId } } } },
      ],
      relations: ['card', 'card.account'],
    });
    if (!transaction) {
      throw new NotFoundException(`Transaction with ID ${id} not found.`);
    }
    return transaction;
  }

  // --------------------------------------------------------------------------------------------------
  // Métodos CRUD básicos restantes
  // --------------------------------------------------------------------------------------------------

  async updateForUser(id: number, _dto: UpdateTransactionDto, userId: number) {
    await this.findOneForUser(id, userId);
    // Implementar lógica de reversión de balance y nueva aplicación aquí si fuera necesario
    return `This action updates transaction #${id}`;
  }

  async removeForUser(id: number, userId: number) {
    await this.findOneForUser(id, userId);
    await this.transactionRepository.delete(id);
    return { message: `Transaction with ID ${id} deleted.` };
  }
}
