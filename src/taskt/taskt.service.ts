import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Taskt } from './entities/taskt.entity';
import { User } from 'src/users/entities/user.entity';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { AccessService } from 'src/common/access/access.service';
import { bloquear } from 'src/common/access/bloquear';
import { centavos } from 'src/common/centavos';
import { registrarUso, usadoDe } from 'src/presupuesto/uso';
import { CreateTasktDto } from './dto/create-taskt.dto';
import { UpdateTasktDto } from './dto/update-taskt.dto';
import { TransactionService } from 'src/transaction/transaction.service';
import { TransactionType } from 'src/transaction/enum/transaction-type.enum';
import { TransactionCategory } from 'src/transaction/enum/transaction-category.enum';

/** Lo ya pagado por la tarea: así reabrirla no lo cobra otra vez. */
function cobradoDe(task: Taskt) {
  // Las anteriores a `cobrado` solo guardan lo gastado.
  return Number(task.cobrado ?? (task.isCompleted ? task.spentAmount : 0));
}

@Injectable()
export class TasktService {
  constructor(
    @InjectRepository(Taskt)
    private taskRepository: Repository<Taskt>,
    @InjectRepository(User)
    private userRepository: Repository<User>,
    private access: AccessService,
    private transactionService: TransactionService,
  ) {}

  async create(dto: CreateTasktDto, creatorId: number) {
    const creator = await this.userRepository.findOne({
      where: { id: creatorId },
    });
    if (!creator) throw new NotFoundException('Creator not found');

    const presupuesto = await this.access.presupuesto(
      dto.presupuestoId,
      creatorId,
    );

    const usersToAssign = [creator];
    if (dto.userIds && dto.userIds.length > 0) {
      const extraUsers = await this.userRepository.findByIds(dto.userIds);
      if (extraUsers.length !== dto.userIds.length) {
        throw new NotFoundException('One or more users do not exist');
      }
      usersToAssign.push(...extraUsers);
    }

    const task = this.taskRepository.create({
      title: dto.title,
      description: dto.description || '',
      isCompleted: dto.isCompleted || false,
      type: dto.type,
      presupuesto,
      users: usersToAssign,
    });

    return await this.taskRepository.save(task);
  }

  async findAll(userId: number) {
    return this.taskRepository
      .createQueryBuilder('task')
      .leftJoinAndSelect('task.users', 'user')
      .leftJoinAndSelect('task.presupuesto', 'presupuesto')
      .where('user.id = :userId', { userId })
      .getMany();
  }

  async findOne(
    id: number,
    userId: number,
    em: EntityManager = this.taskRepository.manager,
  ) {
    const task = await em.findOne(Taskt, {
      where: { id },
      relations: ['users', 'presupuesto', 'presupuesto.card'],
    });
    if (!task) throw new NotFoundException(`Task ${id} not found`);

    const isAllowed = task.users.some((u) => u.id === userId);
    if (!isAllowed) throw new ForbiddenException('Not your task');

    return task;
  }

  async update(id: number, updateTasktDto: UpdateTasktDto, userId: number) {
    return this.taskRepository.manager.transaction(async (em) => {
      await bloquear(em, Taskt, id);
      const task = await this.findOne(id, userId, em);
      // La web paga con un gasto aparte y después envía juntos la marca y el importe.
      // Uno sin el otro no indica un pago. Lo gastado antes admitía negativos: el 0
      // de `pagado` impide que consten como cobrado.
      const { isCompleted, spentAmount } = updateTasktDto;
      const pagado = isCompleted ? (spentAmount ?? 0) : 0;
      const cobrado = Math.max(cobradoDe(task), pagado);
      Object.assign(task, updateTasktDto, { cobrado });
      return em.save(task);
    });
  }

  /** Cobro, presupuesto y tarea se guardan juntos: si algo falla, nada cambia. */
  async markAsCompleted(id: number, userId: number, amount?: number) {
    return this.taskRepository.manager.transaction(async (em) => {
      await bloquear(em, Taskt, id);
      const task = await this.findOne(id, userId, em);

      if (task.isCompleted) {
        throw new BadRequestException('Task is already completed');
      }

      if (!task.presupuesto) {
        throw new BadRequestException('This task has no associated budget');
      }

      const spentAmount =
        amount !== undefined ? amount : Number(task.spentAmount);
      if (spentAmount <= 0) {
        throw new BadRequestException('Must provide a valid spent amount');
      }

      const cobrado = cobradoDe(task);
      const pendiente = centavos(spentAmount - cobrado);
      // Una tarea reabierta solo paga lo que falte, y pagar menos no devuelve dinero.
      if (cobrado > 0 && pendiente <= 0) {
        task.isCompleted = true;
        task.spentAmount = cobrado;
        return em.save(task);
      }

      await bloquear(em, Presupuesto, task.presupuesto.id);
      const presupuesto = await em.findOneOrFail(Presupuesto, {
        where: { id: task.presupuesto.id },
        relations: ['card'],
      });
      if (!presupuesto.card) {
        throw new BadRequestException(
          'The budget associated with this task has no card',
        );
      }

      const usado = usadoDe(presupuesto);
      if (pendiente > centavos(Number(presupuesto.presupuesto) - usado)) {
        throw new BadRequestException(
          'Fondos insuficientes en el presupuesto para completar la tarea',
        );
      }

      await this.transactionService.createForUser(
        {
          transactionType: TransactionType.WITHDRAW,
          amount: pendiente,
          description: `Tarea completada: ${task.title}`,
          cardId: presupuesto.card.id,
          category: TransactionCategory.OTHER_EXPENSE,
        },
        userId,
        em,
      );

      registrarUso(presupuesto, usado + pendiente);
      await em.save(presupuesto);

      task.presupuesto = presupuesto;
      task.isCompleted = true;
      task.spentAmount = spentAmount;
      task.cobrado = spentAmount;
      return em.save(task);
    });
  }

  async remove(id: number, userId: number) {
    const task = await this.findOne(id, userId);
    return this.taskRepository.remove(task);
  }
}
