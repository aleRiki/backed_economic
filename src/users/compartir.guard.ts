import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { ActiveUserInterface } from 'src/common/interfaces/active-user.interface';
import { ContactosService } from './contactos.service';

/**
 * Guard global, después de AuthGuard: revisa `userIds` venga en la ruta que venga,
 * para que una nueva no pueda olvidarse. Existan o no, se responde lo mismo.
 */
@Injectable()
export class CompartirGuard implements CanActivate {
  constructor(private readonly contactos: ContactosService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, body } = context.switchToHttp().getRequest<{
      user?: ActiveUserInterface;
      body?: { userIds?: unknown };
    }>();
    // También suelto: `IsInt({ each: true })` deja pasar un número sin lista.
    const ids = [body?.userIds ?? []].flat();
    if (!user || !ids.length) return true;
    if (await this.contactos.puedeCompartir(user.id, ids)) return true;
    throw new BadRequestException(
      'Busca a cada persona por su correo antes de compartir con ella.',
    );
  }
}
