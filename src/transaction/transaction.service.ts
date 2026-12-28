import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Transaction } from './entities/transaction.entity';
import { Card } from 'src/card/entities/card.entity';
import { Account } from 'src/accounts/entities/account.entity';
import { AccessService } from 'src/common/access/access.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransactionType } from './enum/transaction-type.enum';

/** `skipBalanceCheck` es interno: nunca llega desde el cliente. */
type InternalTransaction = CreateTransactionDto & {
  skipBalanceCheck?: boolean;
};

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

  /** Entrada pública: exige que la tarjeta sea del usuario o compartida con él. */
  async createForUser(dto: CreateTransactionDto, userId: number) {
    await this.access.card(dto.cardId, userId);
    return this.create(dto);
  }

  /**
   * Crea una nueva transacción (depósito o retiro) y actualiza los balances de la tarjeta y la cuenta.
   * La lógica para el retiro ('withdraw') y el depósito ('deposit') es manejada.
   */
  /** Uso interno: quien llama ya comprobó el acceso a la tarjeta. */
  async create(createTransactionDto: InternalTransaction) {
    // 1. Desestructurar DTO
    // ✅ CORRECCIÓN: Incluir 'category' en la desestructuración
    const { transactionType, category, amount, description, cardId, skipBalanceCheck } = createTransactionDto;

    // 2. Buscar la tarjeta y su cuenta asociada
    const card = await this.cardRepository.findOne({
      where: { id: cardId },
      relations: ['account'],
    });

    if (!card || !card.account) {
      throw new NotFoundException(`Card or linked account not found for ID ${cardId}.`);
    }

    // 3. Preparar montos y balances
    const numericAmount = Number(amount);
    
    // MEJORA DE PRECISIÓN: Convertir a números y usar toFixed(2) al guardar.
    let newCardBalance = Number(card.balance);
    let newAccountBalance = Number(card.account.balance);

    // 4. Actualizar balances según el tipo de transacción
    if (transactionType === TransactionType.DEPOSIT) {
      newCardBalance += numericAmount;
      newAccountBalance += numericAmount;
    } else if (transactionType === TransactionType.WITHDRAW) {
      if (!skipBalanceCheck && numericAmount > newCardBalance) {
        throw new BadRequestException('Insufficient funds on the card.');
      }
      // Lógica de retiro: resta el monto del balance de la tarjeta y la cuenta
      newCardBalance -= numericAmount;
      newAccountBalance -= numericAmount;
    } else {
      throw new BadRequestException('Invalid transaction type.');
    }

    // 5. Guardar la nueva transacción
    const transaction = this.transactionRepository.create({
      transactionType,
      // ✅ CORRECCIÓN: Incluir 'category' aquí para que se guarde el valor correcto
      category, 
      amount: numericAmount,
      description,
      card,
    });
    await this.transactionRepository.save(transaction);

    // 6. Actualizar y guardar balance de la tarjeta
    // Usamos parseFloat(toFixed(2)) para mitigar problemas de coma flotante
    card.balance = parseFloat(newCardBalance.toFixed(2));
    await this.cardRepository.save(card);

    // 7. Actualizar y guardar balance de la cuenta vinculada
    card.account.balance = parseFloat(newAccountBalance.toFixed(2));
    await this.accountRepository.save(card.account);

    return {
      message: 'Transaction processed successfully',
      transaction,
      updatedCardBalance: card.balance,
      updatedAccountBalance: card.account.balance,
    };
}
  // --------------------------------------------------------------------------------------------------
  // Métodos de Consulta
  // --------------------------------------------------------------------------------------------------

  /**
   * Busca todas las transacciones asociadas a un usuario específico a través de la relación Tarjeta -> Cuenta.
   */
  async findAllForUser(userId: number) {
    const accounts = await this.accountRepository.find({
      where: [
        { owner: { id: userId } },
        { users: { id: userId } },
      ],
    });
    const accountIds = accounts.map(a => a.id);
    if (accountIds.length === 0) return [];

    const cards = await this.cardRepository.find({
      where: { account: { id: In(accountIds) } },
    });
    const cardIds = cards.map(c => c.id);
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

  async updateForUser(
    id: number,
    _dto: UpdateTransactionDto,
    userId: number,
  ) {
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