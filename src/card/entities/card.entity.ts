import { Account } from 'src/accounts/entities/account.entity';
import { recorte, type Marca } from 'src/card/marca';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { Transaction } from 'src/transaction/entities/transaction.entity';
import {
  Column,
  DeleteDateColumn,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity()
export class Card {
  @PrimaryGeneratedColumn()
  id: number;
  /** Solo las cuatro últimas cifras; el recorte cubre las guardadas antes completas. */
  @Column({ type: 'varchar', transformer: recorte })
  number: string;
  @Column({ type: 'varchar', length: 12, nullable: true })
  marca: Marca | null;
  @ManyToOne(() => Account, (account) => account.id)
  account: Account;
  @DeleteDateColumn()
  deletedAt: Date;
   @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  balance: number; 
  @OneToMany(() => Transaction, (transaction) => transaction.card)
  transactions: Transaction[];
  @OneToMany(() => Presupuesto, (presupuesto) => presupuesto.card)
  presupuestos: Presupuesto[];
}
