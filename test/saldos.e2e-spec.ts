import { JwtService } from '@nestjs/jwt';
import { AccountsService } from 'src/accounts/accounts.service';
import { Account } from 'src/accounts/entities/account.entity';
import { CardService } from 'src/card/card.service';
import { Card } from 'src/card/entities/card.entity';
import { Meta } from 'src/metas/entities/meta.entity';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { Taskt } from 'src/taskt/entities/taskt.entity';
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

  it('el saldo de una cuenta solo lo cambia a mano su dueño', async () => {
    const { account } = await e.tarjeta(ana, [beto]);
    const ruta = `/accounts/${account.id}`;
    await e.pedir('patch', ruta, beto, { balance: 5000 }).expect(403);
    expect(await saldoCuenta(account.id)).toBe(100);
    // Cambiar la moneda, o dejarla vacía, cambia lo que vale el saldo.
    await e.pedir('patch', ruta, beto, { type: 'CUP' }).expect(403);
    for (const vacio of [
      { type: '' },
      { type: '   ' },
      { type: null },
      { balance: null },
    ]) {
      await e.pedir('patch', ruta, beto, vacio).expect(400);
      await e.pedir('patch', ruta, ana, vacio).expect(400);
    }
    await e.pedir('patch', ruta, beto, { typeAccount: 'personal' }).expect(403);
    // Editar otro dato reenviando el saldo que ya tenía no es cambiarlo.
    await e
      .pedir('patch', ruta, beto, {
        name: 'Z',
        balance: 100,
        type: 'USD',
        typeAccount: 'familiar',
      })
      .expect(200);
    await e.pedir('patch', ruta, ana, { balance: 70 }).expect(200);
    expect(await saldoCuenta(account.id)).toBe(70);
  });

  it('un presupuesto o una meta solo lo borra quien lo creó, y nadie lo expulsa', async () => {
    const { card } = await e.tarjeta(ana, [beto]);
    const userIds = [beto.id];
    const p = await presupuesto(ana, card.id, { userIds });
    const m = await crear(ana, '/metas', {
      name: 'M',
      type: 'ahorro',
      amount: 10,
      cardId: card.id,
      userIds,
    });
    for (const ruta of [`/presupuesto/${p.id}`, `/metas/${m.id}`]) {
      await e.pedir('delete', ruta, beto).expect(403);
      await e.pedir('patch', ruta, beto, { userIds }).expect(200);
      const { body } = await e.pedir('get', ruta, ana).expect(200);
      const ids = (body as { users: { id: number }[] }).users.map((u) => u.id);
      expect(ids.sort()).toEqual([ana.id, beto.id]);
      await e.pedir('patch', ruta, ana, { userIds: [] }).expect(200);
      await e.pedir('get', ruta, beto).expect(404);
      await e.pedir('delete', ruta, ana).expect(200);
    }
  });

  it('en los anteriores a guardar quién los creó, decide cualquier miembro', async () => {
    const { card } = await e.tarjeta(ana, [beto]);
    const p = await presupuesto(ana, card.id, { userIds: [beto.id] });
    await e.db.getRepository(Presupuesto).update(p.id, { creador: null });
    await e.pedir('delete', `/presupuesto/${p.id}`, beto).expect(200);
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

describe('las metas no repiten movimientos', () => {
  const meta = (extra: object) =>
    crear(ana, '/metas', { name: 'M', type: 'ahorro', amount: 40, ...extra });
  const cambiar = async (id: number, ...cambios: object[]) => {
    for (const c of cambios) {
      await e.pedir('patch', `/metas/${id}`, ana, c).expect(200);
    }
  };

  it('de ahorro: ni al 100 % tras completarla, ni al reabrirla, ni al bajar y subir', async () => {
    const { card } = await e.tarjeta(ana);
    const una = await meta({ cardId: card.id });
    await cambiar(
      una.id,
      { completed: true },
      { progreso: 100 },
      { completed: false },
      { progreso: 100 },
      { completed: true },
    );
    expect(await e.saldo(card.id)).toBe(140);
    const otra = await meta({ cardId: card.id });
    await cambiar(otra.id, { progreso: 50 }, { progreso: 0 }, { progreso: 50 });
    // Antes de completarla: completar rellena la diferencia y la taparía.
    expect(await e.saldo(card.id)).toBe(160);
    await cambiar(otra.id, { completed: true });
    expect(await e.saldo(card.id)).toBe(180);
  });

  it.each(['ahorro', 'gasto'])(
    'una de %s que ya movió dinero no cambia de tipo',
    async (type) => {
      const { card } = await e.tarjeta(ana);
      const p = await presupuesto(ana, card.id);
      const recursos = { cardId: card.id, presupuestoId: p.id };
      const otro = type === 'gasto' ? 'ahorro' : 'gasto';
      const saldo = type === 'gasto' ? 90 : 110;
      const m = await meta({ type, amount: 10, ...recursos });
      await cambiar(m.id, { completed: true });
      for (const extra of [{}, { completed: false }]) {
        await e
          .pedir('patch', `/metas/${m.id}`, ana, {
            type: otro,
            ...recursos,
            ...extra,
          })
          .expect(400);
      }
      await cambiar(
        m.id,
        { type, completed: false },
        { type, completed: true },
      );
      expect(await e.saldo(card.id)).toBe(saldo);
    },
  );

  it('sin dinero movido cambia de tipo y se completa según el nuevo', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id);
    const m = await meta({ type: 'gasto', amount: 10, presupuestoId: p.id });
    await cambiar(m.id, { type: 'ahorro', cardId: card.id, completed: true });
    expect(await e.saldo(card.id)).toBe(110);
    // Lo movido en esa misma petición consta: reabrirla no lo repite.
    await cambiar(m.id, { completed: false }, { completed: true });
    expect(await e.saldo(card.id)).toBe(110);
  });

  it.each(['ahorro', 'gasto'])(
    'una de %s a medias tampoco cambia de tipo, aunque sea anterior a guardar lo movido',
    async (type) => {
      const { card } = await e.tarjeta(ana);
      const p = await presupuesto(ana, card.id);
      const recursos = { cardId: card.id, presupuestoId: p.id };
      const otro = type === 'gasto' ? 'ahorro' : 'gasto';
      const m = await meta({ type, ...recursos });
      await cambiar(m.id, { progreso: 50 });
      const saldo = await e.saldo(card.id);
      const cambiarTipo = () =>
        e
          .pedir('patch', `/metas/${m.id}`, ana, { ...recursos, type: otro })
          .expect(400);
      await cambiarTipo();
      await e.db.getRepository(Meta).update(m.id, { movido: null });
      await cambiarTipo();
      expect(await e.saldo(card.id)).toBe(saldo);
    },
  );

  it('bajar el avance no mueve dinero aunque antes subiera el total', async () => {
    const { card } = await e.tarjeta(ana);
    const ahorro = await meta({ cardId: card.id, amount: 100 });
    await cambiar(
      ahorro.id,
      { progreso: 50 },
      { amount: 200 },
      { progreso: 49 },
    );
    expect(await e.saldo(card.id)).toBe(150);

    const p = await presupuesto(ana, card.id, { presupuesto: 40 });
    const g = await meta({ type: 'gasto', presupuestoId: p.id });
    await cambiar(g.id, { progreso: 50 });
    await e
      .pedir('patch', `/presupuesto/${p.id}`, ana, { presupuesto: 80 })
      .expect(200);
    await cambiar(g.id, { progreso: 49 });
    expect(await e.saldo(card.id)).toBe(130);
  });

  it('reenviar el mismo avance no mueve dinero aunque cambie el total', async () => {
    const { card } = await e.tarjeta(ana);
    const ahorro = await meta({ cardId: card.id, amount: 100 });
    await cambiar(
      ahorro.id,
      { progreso: 50 },
      { amount: 200 },
      { name: 'x', progreso: 50 },
    );
    expect(await e.saldo(card.id)).toBe(150);
    // La columna es entera: vacío o con decimales sigue siendo el mismo avance.
    for (const progreso of [null, 50.4]) await cambiar(ahorro.id, { progreso });
    expect(await e.saldo(card.id)).toBe(150);
    await cambiar(ahorro.id, { progreso: 60 });
    expect(await e.saldo(card.id)).toBe(220);

    const p = await presupuesto(ana, card.id, { presupuesto: 40 });
    const g = await meta({ type: 'gasto', presupuestoId: p.id });
    await cambiar(g.id, { progreso: 50 });
    await e
      .pedir('patch', `/presupuesto/${p.id}`, ana, { presupuesto: 80 })
      .expect(200);
    await cambiar(g.id, { name: 'x', progreso: 50 });
    expect(await e.saldo(card.id)).toBe(200);
  });

  it('subir el objetivo ajustando el avance, como hace la web, no mueve dinero', async () => {
    const { card } = await e.tarjeta(ana);
    const una = await meta({ cardId: card.id, amount: 100 });
    await cambiar(una.id, { completed: true });
    await cambiar(una.id, { amount: 1000, completed: false, progreso: 10 });
    expect(await e.saldo(card.id)).toBe(200);
    await cambiar(una.id, { progreso: 20 });
    expect(await e.saldo(card.id)).toBe(300);
  });

  it('las anteriores, que no guardaban lo movido, tampoco repiten', async () => {
    const { card } = await e.tarjeta(ana);
    const metas = e.db.getRepository(Meta);
    const hecha = await meta({ cardId: card.id });
    await metas.update(hecha.id, { completed: true });
    await cambiar(hecha.id, { completed: false }, { completed: true });
    expect(await e.saldo(card.id)).toBe(100);
    const media = await meta({ cardId: card.id });
    await metas.update(media.id, { progreso: 50 });
    await cambiar(media.id, { completed: true });
    expect(await e.saldo(card.id)).toBe(120);
  });

  it('de gasto: ni al reabrirla ni al avanzarla ya completada', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id);
    const m = await meta({ type: 'gasto', amount: 10, presupuestoId: p.id });
    await cambiar(
      m.id,
      { completed: true },
      { progreso: 100 },
      { completed: false },
      { completed: true },
    );
    expect(await e.saldo(card.id)).toBe(90);
  });

  it('un progreso vacío o menor no borra lo gastado del presupuesto', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id, { presupuesto: 40 });
    const m = await meta({ type: 'gasto', amount: 40, presupuestoId: p.id });
    await cambiar(
      m.id,
      { progreso: 50 },
      { progreso: null },
      { progreso: 50 },
      { progreso: 0 },
      { progreso: 50 },
    );
    expect(await e.saldo(card.id)).toBe(80);
  });

  it.each(['gasto', 'ahorro'])(
    'completar una de %s varias veces a la vez mueve el dinero una vez',
    async (type) => {
      const { card } = await e.tarjeta(ana);
      const p = await presupuesto(ana, card.id);
      const m = await meta({
        type,
        amount: 10,
        ...(type === 'gasto' ? { presupuestoId: p.id } : { cardId: card.id }),
      });
      await Promise.all(
        Array.from({ length: 5 }, () => cambiar(m.id, { completed: true })),
      );
      expect(await e.saldo(card.id)).toBe(type === 'gasto' ? 90 : 110);
    },
  );

  it('dos metas a la vez no gastan más que su presupuesto', async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id);
    const gastar = { type: 'gasto', presupuestoId: p.id };
    const metas = [await meta(gastar), await meta(gastar)];
    const estados = await Promise.all(
      metas.map((m) =>
        e
          .pedir('patch', `/metas/${m.id}`, ana, { completed: true })
          .then((r) => r.status),
      ),
    );
    expect(estados.sort()).toEqual([200, 400]);
    expect(await e.saldo(card.id)).toBe(60);
  });

  it('un miembro no cambia el avance de un presupuesto ajeno', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id);
    await e
      .pedir('patch', `/presupuesto/${id}`, ana, { porcentajeCumplido: 50 })
      .expect(200);
    const m = await meta({
      type: 'gasto',
      presupuestoId: id,
      userIds: [beto.id],
    });
    await e
      .pedir('patch', `/metas/${m.id}`, beto, { progreso: 10 })
      .expect(404);
    // Reenviar el avance que ya tenía no es un cambio.
    await e
      .pedir('patch', `/metas/${m.id}`, beto, { name: 'Z', progreso: 0 })
      .expect(200);
    const p = await e.db.getRepository(Presupuesto).findOneByOrFail({ id });
    expect(p.porcentajeCumplido).toBe(50);
  });
});

describe('las tareas no repiten cobros', () => {
  const tarea = async () => {
    const { card } = await e.tarjeta(ana);
    const p = await presupuesto(ana, card.id);
    const t = await crear(ana, '/taskt', {
      title: 'T',
      type: 'x',
      presupuestoId: p.id,
      userIds: [ana.id, beto.id],
    });
    const ruta = `/taskt/${t.id}`;
    return {
      ruta,
      saldo: () => e.saldo(card.id),
      pagarAparte: (amount: number) =>
        crear(ana, '/transaction', gasto(card.id, amount)),
      // Como quedó guardada antes de existir `cobrado`.
      antigua: (spentAmount: number, isCompleted = true) =>
        e.db
          .getRepository(Taskt)
          .update(t.id, { isCompleted, spentAmount, cobrado: null }),
      usado: async () =>
        Number(
          (await e.db.getRepository(Presupuesto).findOneByOrFail({ id: p.id }))
            .usado,
        ),
      gastado: async () =>
        Number((await e.pedir('get', ruta, ana)).body.spentAmount),
      editar: (c: object) => e.pedir('patch', ruta, ana, c).expect(200),
      completar: (c: object) =>
        e.pedir('patch', `${ruta}/completed`, ana, c).expect(200),
    };
  };

  it('al reabrirla y completarla solo cobra lo que falte', async () => {
    const t = await tarea();
    await t.completar({ amount: 10 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 10 });
    expect(await t.saldo()).toBe(90);
    expect(await movimientos()).toBe(1);
    // Aunque se cambie a mano lo gastado.
    await t.editar({ isCompleted: false, spentAmount: 0 });
    await t.completar({ amount: 15 });
    expect(await t.saldo()).toBe(85);
    expect(await t.usado()).toBe(15);
    // Completarla por menos no devuelve dinero: sigue constando lo cobrado.
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 5 });
    expect(await t.saldo()).toBe(85);
    expect(await t.gastado()).toBe(15);
  });

  it('la marcada con un gasto aparte, como hace la web, no se cobra después', async () => {
    const t = await tarea();
    await t.editar({ isCompleted: true, spentAmount: 10 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 10 });
    expect(await t.saldo()).toBe(100);
  });

  it('marcarla con un importe menor no rebaja lo ya cobrado', async () => {
    const t = await tarea();
    await t.completar({ amount: 10 });
    await t.editar({ isCompleted: false });
    await t.editar({ isCompleted: true, spentAmount: 3 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 10 });
    expect(await t.saldo()).toBe(90);
  });

  it('con el importe apuntado antes de completarla, lo cobra', async () => {
    const t = await tarea();
    await t.editar({ spentAmount: 10 });
    await t.completar({});
    expect(await t.saldo()).toBe(90);
  });

  it('un gasto negativo se rechaza y no carga de más a otra persona', async () => {
    const t = await tarea();
    await e
      .pedir('patch', t.ruta, beto, { isCompleted: true, spentAmount: -50 })
      .expect(400);
    // Pudo guardarse antes de rechazarlos.
    await t.antigua(-50);
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 10 });
    expect(await t.saldo()).toBe(90);
  });

  it('marcada sin pagar y pagada después aparte, no se cobra otra vez', async () => {
    const t = await tarea();
    await t.editar({ isCompleted: true });
    await t.editar({ isCompleted: false });
    await t.pagarAparte(10);
    await t.editar({ isCompleted: true, spentAmount: 10 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 10 });
    expect(await t.saldo()).toBe(90);
    // Otra parte pagada aparte se suma a lo que ya constaba.
    await t.editar({ isCompleted: false });
    await t.pagarAparte(5);
    await t.editar({ isCompleted: true, spentAmount: 15 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 15 });
    expect(await t.saldo()).toBe(85);
  });

  it('un importe solo apuntado no consta como pagado', async () => {
    const t = await tarea();
    await t.editar({ spentAmount: 10 });
    await t.editar({ isCompleted: false });
    await t.editar({ isCompleted: true });
    await t.editar({ isCompleted: false });
    await t.completar({});
    expect(await t.saldo()).toBe(90);
    expect(await t.usado()).toBe(10);
  });

  it('cambiar a mano lo gastado no altera lo que consta como pagado', async () => {
    const t = await tarea();
    await t.completar({ amount: 10 });
    await t.editar({ spentAmount: 0 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 10 });
    expect(await t.saldo()).toBe(90);
    await t.editar({ spentAmount: 40 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 15 });
    expect(await t.saldo()).toBe(85);
  });

  it('las anteriores a guardar lo cobrado tampoco se cobran otra vez', async () => {
    const t = await tarea();
    await t.antigua(10);
    await t.editar({ spentAmount: 40 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 15 });
    expect(await t.saldo()).toBe(95);
    // Pendiente, lo apuntado aún no se ha pagado.
    const pendiente = await tarea();
    await pendiente.antigua(10, false);
    await pendiente.completar({});
    expect(await pendiente.saldo()).toBe(90);
  });

  it('reabierta cerca del límite del presupuesto, solo cuenta la diferencia', async () => {
    const t = await tarea();
    await t.completar({ amount: 40 });
    await t.editar({ isCompleted: false });
    await t.completar({ amount: 45 });
    expect(await t.saldo()).toBe(55);
    await t.editar({ isCompleted: false });
    await e
      .pedir('patch', `${t.ruta}/completed`, ana, { amount: 51 })
      .expect(400);
  });
});

describe('el avance de un presupuesto es exacto', () => {
  const comprar = async (presupuestoId: number, amount: number) => {
    const t = await crear(ana, '/taskt', {
      title: 'T',
      type: 'x',
      presupuestoId,
    });
    return e.pedir('patch', `/taskt/${t.id}/completed`, ana, { amount });
  };
  const avance = async (id: number) =>
    (await e.db.getRepository(Presupuesto).findOneByOrFail({ id }))
      .porcentajeCumplido;

  it('muchas tareas pequeñas suman', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id, { presupuesto: 1000 });
    for (let i = 0; i < 5; i++) expect((await comprar(id, 4)).status).toBe(200);
    expect(await avance(id)).toBe(2);
    await e
      .pedir('patch', `/presupuesto/${id}`, ana, { porcentajeCumplido: 3 })
      .expect(200);
    expect(await e.saldo(card.id)).toBe(70);
  });

  it('editar otro dato, o reenviar el mismo avance, no pierde lo gastado', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id, { presupuesto: 1000 });
    await comprar(id, 4);
    await e
      .pedir('patch', `/presupuesto/${id}`, ana, {
        name: 'Z',
        porcentajeCumplido: 0,
        presupuesto: 40,
      })
      .expect(200);
    expect(await avance(id)).toBe(10);
    expect((await comprar(id, 36.01)).status).toBe(400);
    expect((await comprar(id, 36)).status).toBe(200);
    expect(await e.saldo(card.id)).toBe(60);
  });

  it('bajar el avance no se admite: ese dinero ya salió de la tarjeta', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id, { presupuesto: 100 });
    const cambiar = (cuerpo: object) =>
      e.pedir('patch', `/presupuesto/${id}`, ana, cuerpo);
    await cambiar({ porcentajeCumplido: 50 }).expect(200);
    for (const menos of [
      { porcentajeCumplido: 0 },
      { porcentajeCumplido: 49 },
      { usado: 49.99 },
    ]) {
      const { body } = await cambiar({ name: 'Z', ...menos }).expect(400);
      expect((body as { message: string }).message).toMatch(/no puede bajar/);
    }
    await cambiar({ porcentajeCumplido: 50 }).expect(200);
    expect(await avance(id)).toBe(50);
    expect(await e.saldo(card.id)).toBe(50);
  });

  it('tras avanzar una meta, el presupuesto no vuelve a cobrar lo mismo', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id, { presupuesto: 100 });
    const m = await crear(ana, '/metas', {
      name: 'M',
      type: 'gasto',
      amount: 40,
      presupuestoId: id,
    });
    await e.pedir('patch', `/metas/${m.id}`, ana, { progreso: 50 }).expect(200);
    for (const [porcentajeCumplido, estado] of [
      [30, 400],
      [50, 200],
      [60, 200],
    ]) {
      await e
        .pedir('patch', `/presupuesto/${id}`, ana, { porcentajeCumplido })
        .expect(estado);
    }
    expect(await e.saldo(card.id)).toBe(40);
  });

  it('se puede indicar el importe gastado, y se cobra justo eso', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id, { presupuesto: 200 });
    const cambiar = (usado: unknown) =>
      e.pedir('patch', `/presupuesto/${id}`, ana, { usado });
    await cambiar(12.5).expect(200);
    expect(await e.saldo(card.id)).toBe(87.5);
    await cambiar(12.5).expect(200);
    await cambiar(15.07).expect(200);
    expect(await e.saldo(card.id)).toBe(84.93);
    for (const malo of [200.01, 16.001, -1, '16']) {
      await cambiar(malo).expect(400);
    }
    expect(await e.saldo(card.id)).toBe(84.93);
    expect(await avance(id)).toBe(8);
  });

  it('respeta los presupuestos anteriores, que solo guardan el porcentaje', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await presupuesto(ana, card.id, { presupuesto: 100 });
    await e.db
      .getRepository(Presupuesto)
      .update(id, { porcentajeCumplido: 55 });
    expect((await comprar(id, 45.01)).status).toBe(400);
    expect((await comprar(id, 45)).status).toBe(200);
    expect(await avance(id)).toBe(100);
  });
});

describe('editar mientras entra un gasto', () => {
  it('no devuelve el saldo anterior a la cuenta ni a la tarjeta', async () => {
    const { card, account } = await e.tarjeta(ana);
    // El gasto entra justo después de leer lo que se va a editar.
    const gastarTrasLeer = (servicio: AccountsService | CardService) => {
      const leer = servicio.findOneForUser.bind(servicio) as (
        ...a: number[]
      ) => Promise<never>;
      jest
        .spyOn(servicio as CardService, 'findOneForUser')
        .mockImplementationOnce(async (...a) => {
          const leido = await leer(...a);
          await e
            .pedir('post', '/transaction', ana, gasto(card.id, 40))
            .expect(201);
          return leido;
        });
    };
    gastarTrasLeer(e.app.get(AccountsService, { strict: false }));
    const cuenta = await e
      .pedir('patch', `/accounts/${account.id}`, ana, { name: 'Z' })
      .expect(200);
    expect(cuenta.body.name).toBe('Z');
    expect(await saldoCuenta(account.id)).toBe(60);
    gastarTrasLeer(e.app.get(CardService, { strict: false }));
    const tarjeta = await e
      .pedir('patch', `/card/${card.id}`, ana, { number: '9999' })
      .expect(200);
    expect(tarjeta.body.number).toBe('9999');
    expect(await e.saldo(card.id)).toBe(20);
    expect(await saldoCuenta(account.id)).toBe(20);
  });
});
