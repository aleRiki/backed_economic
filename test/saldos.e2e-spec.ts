import { JwtService } from '@nestjs/jwt';
import { Account } from 'src/accounts/entities/account.entity';
import { Card } from 'src/card/entities/card.entity';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { Transaction } from 'src/transaction/entities/transaction.entity';
import { Entorno, Sesion } from './helpers';

let e: Entorno;
let ana: Sesion;
let beto: Sesion;
beforeAll(async () => (e = await Entorno.crear()));
beforeEach(async () => {
  await e.limpiar();
  ana = await e.usuario();
  beto = await e.usuario();
});
afterAll(() => e?.app.close());

const crear = async (s: Sesion, ruta: string, cuerpo: object) =>
  (await e.pedir('post', ruta, s, cuerpo).expect(201)).body as { id: number };
const presupuesto = (s: Sesion, cardId: number, extra = {}) =>
  crear(s, '/presupuesto', {
    name: 'P',
    description: 'd',
    presupuesto: 50,
    cardId,
    ...extra,
  });
const movimientos = () => e.db.getRepository(Transaction).count();
const saldoCuenta = async (id: number) =>
  Number((await e.db.getRepository(Account).findOneByOrFail({ id })).balance);
const gasto = (cardId: number, amount: number) => ({
  transactionType: 'withdraw',
  category: 'other_expense',
  amount,
  description: 'x',
  cardId,
});

describe('ningún gasto supera el saldo', () => {
  it('ni al avanzar un presupuesto, que tampoco cambia', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id, { presupuesto: 1000 });
    await e
      .pedir('patch', `/presupuesto/${id}`, ana, { porcentajeCumplido: 100 })
      .expect(400);
    expect(await e.saldo(card.id)).toBe(100);
    expect(await movimientos()).toBe(0);
    const p = await e.db.getRepository(Presupuesto).findOneByOrFail({ id });
    expect(p.porcentajeCumplido).toBe(0);
    await e
      .pedir('patch', `/presupuesto/${id}`, ana, { porcentajeCumplido: 5 })
      .expect(200);
    expect(await e.saldo(card.id)).toBe(50);
  });

  it('ni al completar una tarea', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id, { presupuesto: 1000 });
    const t = await crear(ana, '/taskt', {
      title: 'T',
      type: 'x',
      presupuestoId: p.id,
    });
    await e
      .pedir('patch', `/taskt/${t.id}/completed`, ana, { amount: 500 })
      .expect(400);
    expect(await e.saldo(card.id)).toBe(100);
    const { body } = await e.pedir('get', `/taskt/${t.id}`, ana);
    expect(body.isCompleted).toBe(false);
  });

  it.each([{ completed: true }, { progreso: 100 }])(
    'ni con una meta de gasto: %j',
    async (cambio) => {
      const { card } = await e.tarjeta(ana);
      const p = await presupuesto(ana, card.id, { presupuesto: 1000 });
      const m = await crear(ana, '/metas', {
        name: 'M',
        type: 'gasto',
        amount: 500,
        presupuestoId: p.id,
      });
      await e.pedir('patch', `/metas/${m.id}`, ana, cambio).expect(400);
      expect(await e.saldo(card.id)).toBe(100);
      const guardado = await e.db
        .getRepository(Presupuesto)
        .findOneByOrFail({ id: p.id });
      expect(guardado.porcentajeCumplido).toBe(0);
    },
  );

  it('ni sumando dos tarjetas de la misma cuenta', async () => {
    const { card, account } = await e.tarjeta(ana);
    const otra = await e.db
      .getRepository(Card)
      .save({ number: 'B', balance: 100, account });
    await e.pedir('post', '/transaction', ana, gasto(card.id, 80)).expect(201);
    await e.pedir('post', '/transaction', ana, gasto(otra.id, 80)).expect(400);
    expect(await saldoCuenta(account.id)).toBe(20);
  });
});

describe('gastos simultáneos', () => {
  it('solo acepta los que caben en el saldo', async () => {
    const { card, account } = await e.tarjeta(ana);
    const estados = await Promise.all(
      Array.from({ length: 12 }, () =>
        e
          .pedir('post', '/transaction', ana, gasto(card.id, 40))
          .then((r) => r.status),
      ),
    );
    expect(estados.filter((s) => s === 201)).toHaveLength(2);
    expect(estados.filter((s) => s === 400)).toHaveLength(10);
    expect(await e.saldo(card.id)).toBe(20);
    expect(await saldoCuenta(account.id)).toBe(20);
    expect(await movimientos()).toBe(2);
  });

  it('tampoco con dos tarjetas de la misma cuenta', async () => {
    const { card, account } = await e.tarjeta(ana);
    const otra = await e.db
      .getRepository(Card)
      .save({ number: 'B', balance: 100, account });
    const estados = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        e
          .pedir(
            'post',
            '/transaction',
            ana,
            gasto(i % 2 ? card.id : otra.id, 40),
          )
          .then((r) => r.status),
      ),
    );
    expect(estados.filter((s) => s === 201)).toHaveLength(2);
    expect(await saldoCuenta(account.id)).toBe(20);
  });

  it('una tarea completada a la vez se cobra una sola vez', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id);
    const t = await crear(ana, '/taskt', {
      title: 'T',
      type: 'x',
      presupuestoId: p.id,
    });
    const estados = await Promise.all(
      Array.from({ length: 5 }, () =>
        e
          .pedir('patch', `/taskt/${t.id}/completed`, ana, { amount: 10 })
          .then((r) => r.status),
      ),
    );
    expect(estados.filter((s) => s === 200)).toHaveLength(1);
    expect(await e.saldo(card.id)).toBe(90);
  });

  it('un avance de presupuesto repetido a la vez se cobra una sola vez', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id);
    await Promise.all(
      Array.from({ length: 5 }, () =>
        e
          .pedir('patch', `/presupuesto/${id}`, ana, { porcentajeCumplido: 20 })
          .expect(200),
      ),
    );
    expect(await e.saldo(card.id)).toBe(90);
  });
});

describe('porcentajes con decimales', () => {
  it('completar una tarea cobra una vez y queda completada', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id, { presupuesto: 30 });
    const t = await crear(ana, '/taskt', {
      title: 'T',
      type: 'x',
      presupuestoId: p.id,
    });
    const ruta = `/taskt/${t.id}/completed`;
    await e.pedir('patch', ruta, ana, { amount: 10 }).expect(200);
    await e.pedir('patch', ruta, ana, { amount: 10 }).expect(400);
    expect(await e.saldo(card.id)).toBe(90);
  });

  it('completar una meta de gasto cobra una vez', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id, { presupuesto: 30 });
    const m = await crear(ana, '/metas', {
      name: 'M',
      type: 'gasto',
      amount: 10,
      presupuestoId: p.id,
    });
    for (let i = 0; i < 2; i++) {
      await e
        .pedir('patch', `/metas/${m.id}`, ana, { completed: true })
        .expect(200);
    }
    expect(await e.saldo(card.id)).toBe(90);
  });

  it('acepta avances decimales en presupuestos y metas', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id);
    await e
      .pedir('patch', `/presupuesto/${p.id}`, ana, { porcentajeCumplido: 9.6 })
      .expect(200);
    expect(await e.saldo(card.id)).toBe(95);
    const m = await crear(ana, '/metas', {
      name: 'M',
      type: 'ahorro',
      amount: 100,
      cardId: card.id,
    });
    await e
      .pedir('patch', `/metas/${m.id}`, ana, { progreso: 4.7 })
      .expect(200);
    expect(await e.saldo(card.id)).toBe(100);
  });
});

describe('ser miembro no da acceso a la tarjeta', () => {
  it('no se gasta por un presupuesto o una tarea compartidos', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id, { userIds: [beto.id] });
    const t = await crear(beto, '/taskt', {
      title: 'T',
      type: 'x',
      presupuestoId: p.id,
    });
    await e
      .pedir('patch', `/presupuesto/${p.id}`, beto, { porcentajeCumplido: 50 })
      .expect(404);
    await e
      .pedir('patch', `/taskt/${t.id}/completed`, beto, { amount: 10 })
      .expect(404);
    expect(await e.saldo(card.id)).toBe(100);
  });

  it('no se mueve dinero por una meta compartida', async () => {
    const { card, account } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id);
    const comun = { name: 'M', amount: 40, userIds: [beto.id] };
    const metas = [
      { type: 'gasto', presupuestoId: p.id },
      { type: 'ahorro', cardId: card.id },
      { type: 'ahorro', accountId: account.id },
    ];
    for (const extra of metas) {
      const m = await crear(ana, '/metas', { ...comun, ...extra });
      for (const cambio of [{ progreso: 50 }, { completed: true }]) {
        await e.pedir('patch', `/metas/${m.id}`, beto, cambio).expect(404);
      }
    }
    expect(await e.saldo(card.id)).toBe(100);
  });

  it('con la cuenta compartida sí se puede gastar', async () => {
    const { card } = await e.tarjeta(ana, [beto]);
    const p = await presupuesto(ana, card.id, { userIds: [beto.id] });
    await e
      .pedir('patch', `/presupuesto/${p.id}`, beto, { porcentajeCumplido: 50 })
      .expect(200);
    expect(await e.saldo(card.id)).toBe(75);
  });
});

describe('editar algo compartido conserva a sus miembros', () => {
  it('en presupuestos, metas y cuentas', async () => {
    const { card, account } = await e.tarjeta(ana, [beto]);
    const p = await presupuesto(ana, card.id, { userIds: [beto.id] });
    const m = await crear(ana, '/metas', {
      name: 'M',
      type: 'ahorro',
      amount: 10,
      cardId: card.id,
      userIds: [beto.id],
    });
    const carla = await e.usuario();
    await e.db
      .createQueryBuilder()
      .relation(Account, 'users')
      .of(account.id)
      .add(carla.id);
    const rutas = [
      `/presupuesto/${p.id}`,
      `/metas/${m.id}`,
      `/accounts/${account.id}`,
    ];
    for (const ruta of rutas) {
      for (const quien of [ana, beto]) {
        await e.pedir('patch', ruta, quien, { name: 'Z' }).expect(200);
        await e.pedir('get', ruta, ana).expect(200);
        await e.pedir('get', ruta, beto).expect(200);
      }
    }
    await e.pedir('get', `/accounts/${account.id}`, carla).expect(200);
  });
});

describe('solo el dueño borra o mueve lo compartido', () => {
  it('un miembro recibe 403 y el dueño puede', async () => {
    const { card, account } = await e.tarjeta(ana, [beto]);
    const deBeto = await e.tarjeta(beto);
    const deAna = await e.tarjeta(ana);
    await e
      .pedir('patch', `/card/${card.id}`, beto, { account: deBeto.account.id })
      .expect(403);
    await e.pedir('delete', `/card/${card.id}`, beto).expect(403);
    await e.pedir('delete', `/accounts/${account.id}`, beto).expect(403);
    await e
      .pedir('patch', `/card/${card.id}`, ana, { account: deAna.account.id })
      .expect(200);
    await e.pedir('delete', `/card/${card.id}`, ana).expect(200);
    await e.pedir('delete', `/accounts/${account.id}`, ana).expect(200);
  });

  it('nadie crea una tarjeta en una cuenta ajena', async () => {
    const { account } = await e.tarjeta(ana);
    await e
      .pedir('post', '/card', beto, {
        number: '4000000000',
        account: account.id,
      })
      .expect(403);
  });
});

describe('tokens no válidos', () => {
  it('rechaza firma ajena, sin firma, caducado y cabecera mal formada', async () => {
    const jwt = e.app.get(JwtService, { strict: false });
    const datos = { id: ana.id, email: ana.email };
    const parte = (o: object) =>
      Buffer.from(JSON.stringify(o)).toString('base64url');
    const malos = [
      new JwtService({ secret: 'otro' }).sign(datos),
      `${parte({ alg: 'none', typ: 'JWT' })}.${parte(datos)}.`,
      jwt.sign(datos, { expiresIn: -10 }),
      'basura',
      '',
    ];
    await e.pedir('get', '/accounts', ana).expect(200);
    for (const token of malos) {
      await e.pedir('get', '/accounts', { ...ana, token }).expect(401);
    }
    await e
      .pedir('get', '/accounts')
      .set('Authorization', ana.token)
      .expect(401);
  });
});
