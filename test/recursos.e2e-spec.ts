import { Role } from 'src/auth/enums/role.enum';
import { Card } from 'src/card/entities/card.entity';
import { Transaction } from 'src/transaction/entities/transaction.entity';
import { Entorno, Sesion } from './helpers';

let e: Entorno;
let ana: Sesion;
let beto: Sesion;
let admin: Sesion;
beforeAll(async () => (e = await Entorno.crear()));
beforeEach(async () => {
  await e.limpiar();
  ana = await e.usuario();
  beto = await e.usuario();
  await e.seConocen(ana, beto);
  admin = await e.usuario(Role.ADMIN);
});
afterAll(() => e?.app.close());

const mov = (cardId: number, extra = {}) => ({
  transactionType: 'withdraw',
  category: 'other_expense',
  amount: 10,
  description: 'x',
  cardId,
  ...extra,
});

describe('transacciones', () => {
  it('solo opera sobre tarjetas propias o compartidas', async () => {
    const { card } = await e.tarjeta(ana);
    const comun = (await e.tarjeta(ana, [beto])).card;
    await e.pedir('post', '/transaction', beto, mov(card.id)).expect(404);
    expect(await e.saldo(card.id)).toBe(100);
    await e.pedir('post', '/transaction', ana, mov(card.id)).expect(201);
    expect(await e.saldo(card.id)).toBe(90);
    await e.pedir('post', '/transaction', beto, mov(comun.id)).expect(201);
  });

  it('no muestra ni borra las de otro usuario', async () => {
    const { card } = await e.tarjeta(ana);
    const { body } = await e
      .pedir('post', '/transaction', ana, mov(card.id))
      .expect(201);
    const ruta = `/transaction/${body.transaction.id}`;
    await e.pedir('get', ruta, beto).expect(404);
    await e.pedir('patch', ruta, beto, { amount: 1 }).expect(404);
    await e.pedir('delete', ruta, beto).expect(404);
    await e.pedir('get', ruta, ana).expect(200);
    await e.pedir('delete', ruta, ana).expect(200);
    expect(await e.db.getRepository(Transaction).count()).toBe(0);
  });

  it.each([-5, 0])('rechaza el importe %d', async (amount) => {
    const { card } = await e.tarjeta(ana);
    await e
      .pedir('post', '/transaction', ana, mov(card.id, { amount }))
      .expect(400);
  });

  it('no deja saltarse el control de saldo', async () => {
    const { card } = await e.tarjeta(ana);
    await e
      .pedir('post', '/transaction', ana, mov(card.id, { amount: 500 }))
      .expect(400);
    await e
      .pedir(
        'post',
        '/transaction',
        ana,
        mov(card.id, { amount: 500, skipBalanceCheck: true }),
      )
      .expect(400);
    expect(await e.saldo(card.id)).toBe(100);
  });
});

describe('tarjetas', () => {
  it('no se puede mover una tarjeta a la cuenta de otro', async () => {
    const deAna = await e.tarjeta(ana);
    const deBeto = await e.tarjeta(beto);
    const ruta = `/card/${deBeto.card.id}`;
    await e
      .pedir('patch', ruta, beto, { account: deAna.account.id })
      .expect(403);
    const otra = await e.tarjeta(beto);
    await e
      .pedir('patch', ruta, beto, {
        account: otra.account.id,
        number: '4111 1111 1111 1234',
      })
      .expect(200);
    const card = await e.db.getRepository(Card).findOneOrFail({
      where: { id: deBeto.card.id },
      relations: ['account'],
    });
    expect(card.account.id).toBe(otra.account.id);
    expect(card.number).toBe('1234');
    expect(card.marca).toBe('visa');
  });
});

describe('presupuestos, metas y tareas', () => {
  const pre = (cardId: number, extra = {}) => ({
    name: 'P',
    description: 'd',
    presupuesto: 50,
    cardId,
    ...extra,
  });
  const crear = async (s: Sesion, cardId: number, extra = {}) =>
    (await e.pedir('post', '/presupuesto', s, pre(cardId, extra)).expect(201))
      .body as { id: number };

  it('un presupuesto no puede usar la tarjeta de otro', async () => {
    const { card } = await e.tarjeta(ana);
    const propia = (await e.tarjeta(beto)).card;
    await e.pedir('post', '/presupuesto', beto, pre(card.id)).expect(404);
    const { id } = await crear(beto, propia.id);
    await e
      .pedir('patch', `/presupuesto/${id}`, beto, { cardId: card.id })
      .expect(404);
  });

  it('el miembro de un presupuesto lo edita sin cambiar su tarjeta', async () => {
    const { card } = await e.tarjeta(ana);
    const { id } = await crear(ana, card.id, { userIds: [beto.id] });
    await e
      .pedir('patch', `/presupuesto/${id}`, beto, {
        name: 'Q',
        cardId: card.id,
      })
      .expect(200);
  });

  it('una meta no puede usar recursos de otro', async () => {
    const { card, account } = await e.tarjeta(ana);
    const { id: presupuestoId } = await crear(ana, card.id);
    const propia = (await e.tarjeta(beto)).card;
    const meta = (extra: object) => ({ name: 'M', amount: 10, ...extra });
    const ajenas = [
      { type: 'ahorro', cardId: card.id },
      { type: 'ahorro', accountId: account.id },
      { type: 'gasto', presupuestoId },
    ];
    for (const ajena of ajenas) {
      await e.pedir('post', '/metas', beto, meta(ajena)).expect(404);
    }
    const { body } = await e
      .pedir(
        'post',
        '/metas',
        beto,
        meta({ type: 'ahorro', cardId: propia.id }),
      )
      .expect(201);
    for (const { type: _type, ...ajena } of ajenas) {
      await e.pedir('patch', `/metas/${body.id}`, beto, ajena).expect(404);
    }
    await e
      .pedir('patch', `/metas/${body.id}`, beto, {
        cardId: propia.id,
        progreso: 50,
      })
      .expect(200);
    expect(await e.saldo(propia.id)).toBe(105);
  });

  it('una tarea no puede usar el presupuesto de otro', async () => {
    const { card } = await e.tarjeta(ana);
    const { id: presupuestoId } = await crear(ana, card.id);
    const tarea = { title: 'T', type: 'x', presupuestoId };
    await e.pedir('post', '/taskt', beto, tarea).expect(404);
    const { body } = await e.pedir('post', '/taskt', ana, tarea).expect(201);
    await e
      .pedir('patch', `/taskt/${body.id}/completed`, ana, { amount: 20 })
      .expect(200);
    expect(await e.saldo(card.id)).toBe(80);
  });
});

describe('datos comunes', () => {
  it('cualquiera crea bancos; solo un administrador los edita o borra', async () => {
    const { body } = await e
      .pedir('post', '/bank', ana, { name: 'B', address: 'C' })
      .expect(201);
    const ruta = `/bank/${body.id}`;
    await e.pedir('patch', ruta, ana, { name: 'Z' }).expect(403);
    await e.pedir('delete', ruta, ana).expect(403);
    await e.pedir('patch', ruta, admin, { name: 'Z' }).expect(200);
    await e.pedir('delete', ruta, admin).expect(200);
  });

  it('solo un administrador cambia las tasas', async () => {
    const tasa = { currency: 'EUR', rateToUSD: 1.1 };
    await e.pedir('post', '/tasa-cambio', ana, tasa).expect(403);
    const { body } = await e
      .pedir('post', '/tasa-cambio', admin, tasa)
      .expect(201);
    const ruta = `/tasa-cambio/${body.id}`;
    await e.pedir('patch', ruta, ana, { rateToUSD: 2 }).expect(403);
    await e.pedir('delete', ruta, ana).expect(403);
    await e.pedir('patch', ruta, admin, { rateToUSD: 2 }).expect(200);
    await e.pedir('delete', ruta, admin).expect(200);
  });
});

describe('pagos', () => {
  it.each([
    { amount: -100, currency: 'usd', name: 'Plan' },
    { amount: 1.5, currency: 'usd', name: 'Plan' },
    { amount: 500, currency: 'dolares', name: 'Plan' },
    { amount: 500, currency: 'usd' },
  ])('rechaza %j antes de llamar a Stripe', async (cuerpo) => {
    await e.pedir('post', '/pago/create-checkout', ana, cuerpo).expect(400);
  });
});

describe('fecha de una meta', () => {
  it('se guarda, se cambia y se quita; sin fecha queda vacía', async () => {
    const { card } = await e.tarjeta(ana);
    const base = { name: 'M', type: 'ahorro', amount: 10, cardId: card.id };
    const sin = await e.pedir('post', '/metas', ana, base).expect(201);
    expect(sin.body).toMatchObject({ fecha: null });
    const { body } = await e
      .pedir('post', '/metas', ana, { ...base, fecha: '2027-06-30' })
      .expect(201);
    const ruta = `/metas/${(body as { id: number }).id}`;
    const fecha = async () =>
      ((await e.pedir('get', ruta, ana)).body as { fecha: string }).fecha;
    expect(await fecha()).toBe('2027-06-30');
    await e.pedir('patch', ruta, ana, { name: 'Z' }).expect(200);
    expect(await fecha()).toBe('2027-06-30');
    await e.pedir('patch', ruta, ana, { fecha: '2028-01-01' }).expect(200);
    expect(await fecha()).toBe('2028-01-01');
    for (const mala of [
      '2027-02-30',
      '30/06/2027',
      '2027-W10-1',
      '2027-06-30T10:00:00Z',
      'mañana',
      5,
    ]) {
      await e.pedir('patch', ruta, ana, { fecha: mala }).expect(400);
    }
    await e.pedir('patch', ruta, ana, { fecha: null }).expect(200);
    expect(await fecha()).toBeNull();
    expect(await e.saldo(card.id)).toBe(100);
  });
});
