import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { Card } from 'src/card/entities/card.entity';
import { Account } from 'src/accounts/entities/account.entity';
import { User } from 'src/users/entities/user.entity';
import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  ManyToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('metas')
export class Meta {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column({ nullable: true, type: 'text' })
  description: string | null;

  @Column({ type: 'varchar', length: 10, default: 'gasto' })
  type: 'gasto' | 'ahorro';

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  amount: number;

  @Column({ default: 0 })
  progreso: number;

  /** Dinero ya movido por la meta; `null` en las que no lo registraban. */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  movido: number | null;

  @Column({ type: 'date', nullable: true })
  fecha: string | null;

  @Column({ default: false })
  completed: boolean;

  @ManyToOne(() => Presupuesto, (p) => p.metas, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  presupuesto: Presupuesto | null;

  @ManyToOne(() => Card, { nullable: true, onDelete: 'SET NULL' })
  card: Card | null;

  @ManyToOne(() => Account, { nullable: true, onDelete: 'SET NULL' })
  account: Account | null;

  /** Quien lo creó; `null` en los anteriores a guardarlo. */
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'creadorId' })
  creador: User | null;

  @Column({ type: 'int', nullable: true })
  creadorId: number | null;

  @ManyToMany(() => User, (user) => user.metas)
  users: User[];
}
