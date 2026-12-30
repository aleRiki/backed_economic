import { Role } from 'src/auth/enums/role.enum';
import { Entorno, Sesion } from './helpers';

/** Con quién se puede compartir, sin que nadie vea a los demás usuarios. */
let e: Entorno;
let ana: Sesion;
let beto: Sesion;
let caro: Sesion;
let vuelta = 0;
beforeAll(async () => (e = await Entorno.crear()));
beforeEach(async () => {
  await e.limpiar();
  // Los intentos y lo encontrado se guardan por persona: cada prueba estrena.
  await e.db.query(
    `select setval(pg_get_serial_sequence('"user"', 'id'), $1)`,
    [++vuelta * 100],
  );
  [ana, beto, caro] = [await e.usuario(), await e.usuario(), await e.usuario()];
});
afterAll(() => e?.app.close());

const lista = async (sesion: Sesion) => {
  const { body } = (await e.pedir('get', '/users', sesion).expect(200)) as {
    body: { id: number }[];
  };
  return body.map(({ id }) => id);
};
const buscar = (sesion: Sesion, email: string) =>
  e.pedir('post', '/users/buscar', sesion, { email });
const cuenta = async (sesion: Sesion, userIds: unknown) => {
  const { bank } = await e.tarjeta(sesion);
  return e.pedir('post', '/accounts', sesion, {
    name: 'Casa',
    type: 'UYU',
    balance: 10,
    typeAccount: 'familiar',
    bankId: bank.id,
    userIds,
  });
};

it('la lista solo enseña a quienes ya comparten algo', async () => {
  expect(await lista(ana)).toEqual([ana.id]);
  await e.tarjeta(ana, [beto]);
  expect(await lista(ana)).toEqual([ana.id, beto.id]);
  expect(await lista(beto)).toEqual([ana.id, beto.id]);
  expect(await lista(caro)).toEqual([caro.id]);
});

it('cuentan también los presupuestos, las metas y las tareas', async () => {
  const { card } = await e.tarjeta(ana);
  await buscar(ana, beto.email).expect(200);
  await e
    .pedir('post', '/presupuesto', ana, {
      name: 'P',
      description: 'D',
      presupuesto: 10,
      cardId: card.id,
      userIds: [beto.id],
    })
    .expect(201);
  expect(await lista(beto)).toEqual([ana.id, beto.id]);
  await buscar(ana, caro.email).expect(200);
  await e
    .pedir('post', '/metas', ana, {
      name: 'M',
      type: 'ahorro',
      amount: 5,
      cardId: card.id,
      userIds: [caro.id],
    })
    .expect(201);
  expect(await lista(caro)).toEqual([ana.id, caro.id]);
  expect(await lista(beto)).toEqual([ana.id, beto.id]);
});

it('un administrador los ve a todos', async () => {
  const admin = await e.usuario(Role.ADMIN);
  expect(await lista(admin)).toHaveLength(4);
});

it('a alguien nuevo se le encuentra por su correo exacto', async () => {
  const hallada = await buscar(ana, ` ${beto.email.toUpperCase()} `).expect(
    200,
  );
  expect(hallada.body).toEqual({
    id: beto.id,
    name: expect.any(String) as string,
    email: beto.email,
  });
  await buscar(ana, beto.email.slice(1)).expect(404);
  await buscar(ana, 'u').expect(400);
  await e.pedir('post', '/users/buscar', undefined, {}).expect(401);
});

it('no se comparte con quien no se buscó, ni se averigua si existe', async () => {
  const rechazos = [
    await cuenta(ana, [beto.id]),
    await cuenta(ana, [9999]),
    await cuenta(ana, [String(beto.id)]),
    await cuenta(ana, [[beto.id]]),
  ];
  for (const r of rechazos) {
    expect(r.status).toBe(400);
    expect(r.body).toEqual(rechazos[0].body);
    expect(JSON.stringify(r.body)).not.toContain(beto.email);
  }
  await buscar(ana, beto.email).expect(200);
  expect((await cuenta(ana, [beto.id])).status).toBe(201);
  // Encontrarla no vale para otra persona.
  expect((await cuenta(caro, [beto.id])).status).toBe(400);
});

it('la regla vale en todo lo que se comparte', async () => {
  for (const ruta of ['/presupuesto', '/metas', '/taskt', '/accounts']) {
    await e.pedir('post', ruta, ana, { userIds: beto.id }).expect(400);
    const { body } = (await e
      .pedir('patch', `${ruta}/1`, ana, { userIds: [beto.id] })
      .expect(400)) as { body: { message: string } };
    expect(body.message).toMatch(/correo/);
  }
});

it('buscar tiene un límite por persona', async () => {
  for (let i = 0; i < 20; i++) await buscar(ana, `x${i}@example.test`);
  await buscar(ana, beto.email).expect(429);
  await buscar(caro, beto.email).expect(200);
});

it('una cuenta borrada no se encuentra', async () => {
  await e.pedir('delete', `/users/${beto.id}`, beto).expect(200);
  await buscar(ana, beto.email).expect(404);
});
