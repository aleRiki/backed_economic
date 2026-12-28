import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { Account } from './entities/account.entity';
import { User } from 'src/users/entities/user.entity';
import { AccessService } from 'src/common/access/access.service';
import { soloDuenio } from 'src/common/access/solo-duenio';
import { Bank } from 'src/bank/entities/bank.entity';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { In } from 'typeorm';
@Injectable()
export class AccountsService {
  constructor(
    @InjectRepository(Account)
    private readonly accountsRepository: Repository<Account>,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Bank) private readonly bankRepository: Repository<Bank>,
    private readonly access: AccessService,
  ) {}
  async create(createAccountDto: CreateAccountDto, userId: number) {
    const user = await this.usersRepository.findOneBy({ id: userId });
    if (!user) throw new NotFoundException('User not found.');

    const bank = await this.bankRepository.findOneBy({
      id: createAccountDto.bankId,
    });
    if (!bank) throw new NotFoundException('Bank not found.');

    // Buscar los usuarios compartidos (solo si es cuenta familiar)
    let sharedUsers: User[] = [];

    if (
      createAccountDto.typeAccount === 'familiar' &&
      Array.isArray(createAccountDto.userIds) &&
      createAccountDto.userIds.length > 0
    ) {
      sharedUsers = await this.usersRepository.findByIds(
        createAccountDto.userIds,
      );
    }

    const account = this.accountsRepository.create({
      name: createAccountDto.name,
      type: createAccountDto.type,
      balance: createAccountDto.balance,
      typeAccount: createAccountDto.typeAccount,
      owner: user,
      bank,
      users: sharedUsers, // 👈 se agregan aquí los usuarios relacionados
    });

    return this.accountsRepository.save(account);
  }

 async findByUser(userId: number) {
  return this.accountsRepository
    .createQueryBuilder('account')
    .leftJoinAndSelect('account.bank', 'bank')
    .leftJoinAndSelect('account.owner', 'owner')
    .leftJoinAndSelect('account.users', 'users')
    .where(
      new Brackets((qb) => {
        qb.where('owner.id = :userId').orWhere('users.id = :userId');
      })
    )
    .setParameter('userId', userId)
    .orderBy('account.createAt', 'DESC')
    .getMany();
}


  async findOneForUser(id: number, userId: number) {
    // El acceso va aparte: filtrar por usuario en la carga dejaría fuera a los
    // demás miembros y, al guardar, perderían la cuenta.
    await this.access.account(id, userId);
    return this.accountsRepository.findOneOrFail({
      where: { id },
      relations: { bank: true, owner: true, users: true },
    });
  }

  async updateForUser(id: number, dto: UpdateAccountDto, userId: number) {
    const account = await this.findOneForUser(id, userId);
    const { name, type, balance, typeAccount } = dto;
    // Reenviar el saldo que ya tenía no es cambiarlo.
    const cambiaSaldo =
      balance !== undefined && Number(balance) !== Number(account.balance);
    // La moneda y el tipo cambian lo que vale la cuenta y quién la comparte.
    const cambiaValor =
      (type && type !== account.type) ||
      (typeAccount && typeAccount !== account.typeAccount);
    if (cambiaSaldo || cambiaValor) soloDuenio(account, userId);
    // Solo lo enviado: guardar la cuenta entera pisaría un gasto simultáneo.
    await this.accountsRepository.update(id, {
      name: name ?? account.name,
      type,
      balance: cambiaSaldo ? balance : undefined,
      typeAccount,
    });
    return this.findOneForUser(id, userId);
  }

  async removeForUser(id: number, userId: number) {
    const account = await this.findOneForUser(id, userId);
    soloDuenio(account, userId);
    return this.accountsRepository.softRemove(account);
  }
}
