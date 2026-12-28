import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Card } from './entities/card.entity';
import { Account } from 'src/accounts/entities/account.entity';
import { soloDuenio } from 'src/common/access/solo-duenio';
import { CreateCardDto } from './dto/create-card.dto';
import { UpdateCardDto } from './dto/update-card.dto';
import { marcaDe, ultimasCuatro } from './marca';

/** Lo que se guarda del número recibido: sus cuatro últimas cifras y la marca. */
const datosDe = ({ number, marca }: UpdateCardDto, actual?: Card) => {
  const ultimas = number ? ultimasCuatro(number) : actual?.number;
  const deducida = number && number.length > 4 ? marcaDe(number) : null;
  const anterior = ultimas === actual?.number ? actual?.marca : null;
  return { number: ultimas, marca: deducida ?? marca ?? anterior ?? null };
};

@Injectable()
export class CardService {
  constructor(
    @InjectRepository(Card) private readonly cardRepository: Repository<Card>,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
  ) {}

  private async accountForUser(accountId: number, userId: number) {
    const account = await this.accountRepository
      .createQueryBuilder('account')
      .leftJoin('account.owner', 'owner')
      .leftJoin('account.users', 'users')
      .where('account.id = :accountId', { accountId })
      .andWhere('(owner.id = :userId OR users.id = :userId)', { userId })
      .getOne();

    if (!account) {
      throw new ForbiddenException('No access to this account.');
    }

    return account;
  }

  async createForUser(dto: CreateCardDto, userId: number) {
    const account = await this.accountForUser(dto.account, userId);
    const card = this.cardRepository.create({
      ...datosDe(dto),
      account,
      balance: Number(account.balance),
    });

    return this.cardRepository.save(card);
  }
  async findAllByUser(userId: number) {
    return this.cardRepository
      .createQueryBuilder('card')
      .leftJoinAndSelect('card.account', 'account')
      .leftJoin('account.owner', 'owner')
      .leftJoin('account.users', 'users')
      .where('owner.id = :userId OR users.id = :userId', { userId })
      .select([
        'card.id',
        'card.number',
        'card.marca',
        'card.balance',
        'account.id',
        'account.name',
        'account.type',
        'account.typeAccount',
      ])
      .orderBy('card.id', 'DESC')
      .getMany();
  }

  async findOneForUser(id: number, userId: number) {
    const card = await this.cardRepository.findOne({
      where: { id },
      relations: ['account', 'account.owner', 'account.users'],
    });

    if (!card) throw new NotFoundException('Card not found.');

    // Verificamos acceso del usuario: dueño o miembro compartido
    const hasAccess =
      card.account.owner?.id === userId ||
      card.account.users?.some((u) => u.id === userId);

    if (!hasAccess) {
      throw new ForbiddenException('No access to this card.');
    }

    return card;
  }
  async updateForUser(id: number, dto: UpdateCardDto, userId: number) {
    const card = await this.findOneForUser(id, userId);
    if (dto.account && dto.account !== card.account.id) {
      soloDuenio(card.account, userId);
      card.account = await this.accountForUser(dto.account, userId);
    }
    // Solo lo que cambia: guardar la tarjeta entera pisaría un gasto simultáneo.
    await this.cardRepository.update(id, {
      ...((dto.number || dto.marca) && datosDe(dto, card)),
      account: { id: card.account.id },
    });
    return this.findOneForUser(id, userId);
  }

  async removeForUser(id: number, userId: number) {
    const card = await this.findOneForUser(id, userId);
    soloDuenio(card.account, userId);
    return this.cardRepository.softRemove(card);
  }
}
