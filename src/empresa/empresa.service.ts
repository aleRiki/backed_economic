import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

export interface Empresa {
  id: number;
  nombre: string;
}

/** Cuánto se espera al almacén antes de avisar. */
const ESPERA_MS = 10_000;

const ultimoDia = (mes: string) => {
  const [anio, numero] = mes.split('-').map(Number);
  return new Date(Date.UTC(anio, numero, 0)).getUTCDate();
};

/** Lee del almacén común las cifras de los negocios. No guarda nada. */
@Injectable()
export class EmpresaService {
  private readonly logger = new Logger(EmpresaService.name);

  async listar(persona: number): Promise<Empresa[]> {
    if (!this.conexion()) return [];
    const { empresas } = await this.leer<{ empresas: Empresa[] }>('', {
      persona,
    });
    return empresas;
  }

  /** Los permisos y los locales los decide StarboardSilver. */
  ver(persona: number, id: number, mes?: string) {
    return this.leer(`/${id}`, {
      persona,
      ...(mes && { desde: `${mes}-01`, hasta: `${mes}-${ultimoDia(mes)}` }),
    });
  }

  private conexion() {
    const url = process.env.ALMACEN_URL?.trim().replace(/\/+$/, '');
    const clave = process.env.ALMACEN_CLAVE_EMPRESA?.trim();
    return url && clave ? { url, clave } : null;
  }

  private async leer<T>(
    ruta: string,
    consulta: Record<string, string | number>,
  ): Promise<T> {
    const conexion = this.conexion();
    const datos = new URLSearchParams(
      Object.entries(consulta).map(([k, v]) => [k, String(v)]),
    );
    let motivo = 'sin configurar';
    if (conexion) {
      try {
        const r = await fetch(
          `${conexion.url}/almacen/v1/empresas${ruta}?${datos}`,
          {
            headers: { authorization: `Bearer ${conexion.clave}` },
            redirect: 'error',
            signal: AbortSignal.timeout(
              Number(process.env.ALMACEN_ESPERA_MS) || ESPERA_MS,
            ),
          },
        );
        if (r.ok) return (await r.json()) as T;
        if (r.status === 403)
          throw new ForbiddenException('No tienes acceso a esa empresa.');
        motivo = `respondió ${r.status}`;
      } catch (error) {
        if (error instanceof ForbiddenException) throw error;
        motivo = error instanceof Error ? error.name : 'error desconocido';
      }
    }
    // El detalle queda en el registro; ni la clave ni la dirección salen de aquí.
    this.logger.error(`Almacén no disponible: ${motivo}`);
    throw new ServiceUnavailableException(
      'Las cifras de la empresa no están disponibles. Inténtalo en unos minutos.',
    );
  }
}
