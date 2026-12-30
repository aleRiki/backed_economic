import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { ActiveUserInterface } from 'src/common/interfaces/active-user.interface';
import { IdentidadService } from 'src/identidad/identidad.service';
import { UsersService } from 'src/users/users.service';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';

/** Guard global: toda ruta exige sesión salvo las marcadas con `@Public()`. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly reflector: Reflector,
    private readonly identidad: IdentidadService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context
      .switchToHttp()
      .getRequest<
        Request & { user: ActiveUserInterface; sesionComun?: string }
      >();
    const token = this.extractTokenFromHeader(request);
    if (!token) throw new UnauthorizedException();

    let id: number;
    let sesion: number | undefined;
    let comun: string | undefined;
    try {
      ({ id, sesion, comun } = await this.jwtService.verifyAsync<{
        id: number;
        sesion?: number;
        comun?: string;
      }>(token));
    } catch {
      throw new UnauthorizedException();
    }

    // El token vive un día: el usuario y su rol se leen de la base.
    const user = id ? await this.usersService.findParaSesion(id) : null;
    if (!user || user.sesion !== (sesion ?? 0))
      throw new UnauthorizedException();
    if (this.identidad.activa) {
      if (!comun || !(await this.identidad.vale(comun)))
        throw new UnauthorizedException();
      request.sesionComun = comun;
    }
    request.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
    return true;
  }

  private extractTokenFromHeader(request: Request) {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
