import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Raw, Repository } from 'typeorm';
import { User } from './entities/user.entity';

/** Lo que dura haber encontrado a alguien: de sobra para rellenar el formulario. */
const RECUERDO_MS = 60 * 60_000;
const MAX_RECUERDOS = 10_000;

/** Las personas de todo lo que comparte `$1`, incluida ella. */
const COMPARTEN = `
  with miembro as not materialized (
    select 'cuenta' que, id cual, "ownerId" quien from account where "deletedAt" is null
    union all
    select 'cuenta', c."accountId", c."userId" from account_users_user c
      join account a on a.id = c."accountId" and a."deletedAt" is null
    union all
    select 'presupuesto', presupuesto_id, user_id from user_presupuestos
    union all
    select 'meta', meta_id, user_id from user_metas
    union all
    select 'tarea', "tasktId", "userId" from taskt_users_user
  )
  select distinct otro.quien id from miembro yo
  join miembro otro on otro.que = yo.que and otro.cual = yo.cual
  where yo.quien = $1 and otro.quien is not null`;

/**
 * Con quién puede compartir cada persona: con quien ya comparte algo o con quien
 * encontró escribiendo su correo. Así nadie recorre los usuarios por su número.
 */
@Injectable()
export class ContactosService {
  /** «quien-aQuien» y hasta cuándo. En memoria: al reiniciar se vuelve a buscar. */
  private readonly hallados = new Map<string, number>();

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async lista(id: number) {
    return this.users.find({
      select: { id: true, name: true, email: true },
      where: { id: In([id, ...(await this.conQuienComparte(id))]) },
      order: { id: 'ASC' },
    });
  }

  async buscar(quien: number, correo: string) {
    const candidatos = await this.users.find({
      select: { id: true, name: true, email: true },
      where: {
        email: Raw((columna) => `LOWER(${columna}) = LOWER(:correo)`, {
          correo,
        }),
      },
    });
    // Dos cuentas antiguas pueden distinguirse solo en las mayúsculas.
    const persona =
      candidatos.length === 1
        ? candidatos[0]
        : candidatos.find(({ email }) => email === correo);
    if (!persona)
      throw new NotFoundException('No hay ninguna cuenta con ese correo.');
    if (this.hallados.size >= MAX_RECUERDOS) this.hallados.clear();
    this.hallados.set(`${quien}-${persona.id}`, Date.now() + RECUERDO_MS);
    return persona;
  }

  async puedeCompartir(quien: number, ids: unknown[]): Promise<boolean> {
    const nuevos = ids.filter(
      (id) =>
        id !== quien &&
        !(
          typeof id === 'number' &&
          (this.hallados.get(`${quien}-${id}`) ?? 0) > Date.now()
        ),
    );
    if (!nuevos.length) return true;
    const conocidos = new Set<unknown>(await this.conQuienComparte(quien));
    return nuevos.every((id) => conocidos.has(id));
  }

  private async conQuienComparte(id: number): Promise<number[]> {
    const filas = await this.users.query<{ id: number }[]>(COMPARTEN, [id]);
    return filas.map((fila) => fila.id);
  }
}
