import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { hayStarboard, pedirStarboard } from './starboard';

export interface Entrada {
  usuario: number;
  sesion: string;
}
interface EstadoSesion {
  valida: boolean;
  unida: boolean;
}

/** Lo máximo que tarda en notarse que a alguien le cortaron el acceso. */
const VIGENCIA_MS = 5 * 60_000;
/** Con la identidad caída no se le pregunta en cada petición. */
const REINTENTO_MS = 30_000;
const ESPERA_SESION_MS = 3_000;
const MAX_SESIONES = 10_000;

const AVISO =
  'Ahora no se puede comprobar tu cuenta. Inténtalo en unos minutos.';

/** La cuenta común con StarboardSilver. Apagada, economic usa solo su base. */
@Injectable()
export class IdentidadService {
  private readonly sesiones = new Map<
    string,
    { hasta: number; estado: Promise<EstadoSesion> }
  >();

  get activa() {
    return hayStarboard();
  }

  /** `null` si la identidad no reconoce ese correo con esa clave. */
  async entrar(correo: string, clave: string): Promise<Entrada | null> {
    const { estado, cuerpo } = await this.pedir<Entrada>('POST', 'entradas', {
      correo,
      clave,
    });
    if (estado === 404 || estado === 401) return null;
    return this.aceptada(estado, cuerpo);
  }

  /** `null` si esa cuenta ya estaba registrada. */
  async registrar(persona: {
    usuario: number;
    correo: string;
    nombre: string;
    clave: string;
  }): Promise<Entrada | null> {
    const { estado, cuerpo } = await this.pedir<Entrada>(
      'POST',
      'personas',
      persona,
    );
    return estado === 409 ? null : this.aceptada(estado, cuerpo);
  }

  async unir(usuario: number, correo: string, clave: string): Promise<Entrada> {
    const { estado, cuerpo } = await this.pedir<Entrada>('POST', 'uniones', {
      usuario,
      correo,
      clave,
    });
    // 400 y no 401: la sesión de aquí es válida y los clientes la cierran con un 401.
    if (estado === 401)
      throw new BadRequestException(
        'El correo o la contraseña de StarboardSilver no son correctos.',
      );
    return this.aceptada(estado, cuerpo);
  }

  async cambiar(
    usuario: number,
    cambios: { correo?: string; nombre?: string; clave?: string },
  ) {
    if (!this.activa) return;
    const { estado, cuerpo } = await this.pedir(
      'PATCH',
      `personas/${usuario}`,
      cambios,
    );
    // 404: aún no ha entrado desde que existe la identidad; se registra entonces.
    if (estado !== 404) this.aceptada(estado, cuerpo);
  }

  async borrar(usuario: number) {
    if (!this.activa) return;
    const { estado, cuerpo } = await this.pedir(
      'DELETE',
      `personas/${usuario}`,
    );
    this.aceptada(estado, cuerpo);
  }

  /** Con la identidad caída se sigue dentro: el token caduca igualmente en un día. */
  async vale(sesion: string): Promise<boolean> {
    try {
      return (await this.estado(sesion)).valida;
    } catch {
      return true;
    }
  }

  /** Se pregunta una vez por sesión y se recuerda unos minutos. */
  estado(sesion: string): Promise<EstadoSesion> {
    const guardada = this.sesiones.get(sesion);
    if (guardada && guardada.hasta > Date.now()) return guardada.estado;
    if (this.sesiones.size >= MAX_SESIONES) this.olvidar();
    const nueva = {
      hasta: Date.now() + VIGENCIA_MS,
      estado: this.preguntar(sesion),
    };
    nueva.estado.catch(() => (nueva.hasta = Date.now() + REINTENTO_MS));
    this.sesiones.set(sesion, nueva);
    return nueva.estado;
  }

  olvidar() {
    this.sesiones.clear();
  }

  private async preguntar(sesion: string): Promise<EstadoSesion> {
    const { estado, cuerpo } = await pedirStarboard<EstadoSesion>(
      'POST',
      '/identidad/v1/sesiones',
      AVISO,
      { cuerpo: { sesion }, esperaMs: ESPERA_SESION_MS },
    );
    if (estado !== 200) throw new ServiceUnavailableException(AVISO);
    return cuerpo;
  }

  private pedir<T>(
    metodo: 'POST' | 'PATCH' | 'DELETE',
    ruta: string,
    cuerpo?: object,
  ) {
    return pedirStarboard<T>(metodo, `/identidad/v1/${ruta}`, AVISO, {
      cuerpo,
    });
  }

  private aceptada<T>(estado: number, cuerpo: T): T {
    if (estado < 300) return cuerpo;
    const { message } = cuerpo as { message?: unknown };
    const texto = typeof message === 'string' ? message : AVISO;
    if (estado === 403)
      throw new ForbiddenException('Tu acceso a FinanceHom está cortado.');
    if (estado === 409) throw new ConflictException(texto);
    if (estado === 429)
      throw new HttpException(
        'Demasiados intentos. Espera unos minutos y vuelve a probar.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    throw new ServiceUnavailableException(AVISO);
  }
}
