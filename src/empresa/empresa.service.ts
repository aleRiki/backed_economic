import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { pedirStarboard } from 'src/identidad/starboard';

export interface Empresa {
  id: number;
  nombre: string;
}

const AVISO =
  'Las cifras de la empresa no están disponibles. Inténtalo en unos minutos.';

const ultimoDia = (mes: string) => {
  const [anio, numero] = mes.split('-').map(Number);
  return new Date(Date.UTC(anio, numero, 0)).getUTCDate();
};

/**
 * Lee del almacén común las cifras de los negocios. No guarda nada. La empresa y los
 * locales los decide StarboardSilver a partir de la sesión de la persona.
 */
@Injectable()
export class EmpresaService {
  async listar(sesion?: string): Promise<Empresa[]> {
    if (!sesion) return [];
    return (await this.leer<{ empresas: Empresa[] }>('', sesion)).empresas;
  }

  ver(id: number, mes?: string, sesion?: string) {
    const periodo = mes
      ? `?desde=${mes}-01&hasta=${mes}-${ultimoDia(mes)}`
      : '';
    return this.leer(`/${id}${periodo}`, sesion);
  }

  private async leer<T>(ruta: string, sesion?: string): Promise<T> {
    const { estado, cuerpo } = await pedirStarboard<T>(
      'GET',
      `/almacen/v1/empresas${ruta}`,
      AVISO,
      { sesion },
    );
    if (estado === 200) return cuerpo;
    if (estado === 403)
      throw new ForbiddenException('No tienes acceso a esa empresa.');
    throw new ServiceUnavailableException(AVISO);
  }
}
