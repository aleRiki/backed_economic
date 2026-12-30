import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { Account } from 'src/accounts/entities/account.entity';
import { Role } from 'src/auth/enums/role.enum';
import { Bank } from 'src/bank/entities/bank.entity';
import { Card } from 'src/card/entities/card.entity';
import { ContactosService } from 'src/users/contactos.service';
import { User } from 'src/users/entities/user.entity';

export const CLAVE = 'Clave-De-Prueba-1';

export interface Sesion {
  id: number;
  email: string;
  token: string;
}

type Metodo = 'get' | 'post' | 'patch' | 'delete';

export class Entorno {
  private n = 0;

  private constructor(
    readonly app: NestExpressApplication,
    readonly db: DataSource,
  ) {}

  static async crear() {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = modulo.createNestApplication<NestExpressApplication>({
      logger: false,
    });
    configureApp(app);
    await app.init();
    return new Entorno(app, app.get(DataSource));
  }

  /** Vacía las tablas. Se niega a tocar una base que no sea de tests. */
  async limpiar() {
    const base = this.db.options.database;
    if (typeof base !== 'string' || !base.endsWith('_test')) {
      throw new Error('limpiar() solo funciona contra una base *_test');
    }
    const tablas = this.db.entityMetadatas.map((m) => `"${m.tableName}"`);
    await this.db.query(
      `TRUNCATE ${[...new Set(tablas)].join(', ')} RESTART IDENTITY CASCADE`,
    );
  }

  async usuario(role: Role = Role.USER, comun?: string): Promise<Sesion> {
    const email = `u${++this.n}@example.test`;
    const user = await this.db.getRepository(User).save({
      name: `Usuario ${this.n}`,
      email,
      role,
      password: await bcrypt.hash(CLAVE, 4),
    });
    const token = await this.app
      .get(JwtService, { strict: false })
      .signAsync({ id: user.id, email, name: user.name, role, comun });
    return { id: user.id, email, token };
  }

  /** Como si se hubieran buscado por su correo: ya pueden compartir. */
  async seConocen(a: Sesion, b: Sesion) {
    const contactos = this.app.get(ContactosService, { strict: false });
    await contactos.buscar(a.id, b.email);
    await contactos.buscar(b.id, a.email);
  }

  /** Cuenta con saldo 100 y su tarjeta; `compartida` añade miembros. */
  async tarjeta(duenio: Sesion, compartida: Sesion[] = []) {
    const bank = await this.db
      .getRepository(Bank)
      .save({ name: 'Banco', address: 'Calle' });
    const account = await this.db.getRepository(Account).save({
      name: 'Cuenta',
      type: 'USD',
      balance: 100,
      typeAccount: compartida.length ? 'familiar' : 'personal',
      owner: { id: duenio.id },
      users: compartida.map(({ id }) => ({ id })),
      bank,
    });
    const card = await this.db
      .getRepository(Card)
      .save({ number: `T-${++this.n}`, balance: 100, account });
    return { account, card, bank };
  }

  async saldo(cardId: number) {
    const card = await this.db.getRepository(Card).findOneByOrFail({
      id: cardId,
    });
    return Number(card.balance);
  }

  pedir(metodo: Metodo, ruta: string, sesion?: Sesion, cuerpo?: object) {
    const req = request(this.app.getHttpServer())[metodo](`/api/v1${ruta}`);
    if (sesion) void req.set('Authorization', `Bearer ${sesion.token}`);
    return cuerpo ? req.send(cuerpo) : req;
  }
}
