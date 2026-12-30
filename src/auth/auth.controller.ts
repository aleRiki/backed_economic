import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ActiveUser } from 'src/common/active-user/active-user.decorator';
import type { ActiveUserInterface } from 'src/common/interfaces/active-user.interface';
import { IdentidadService } from 'src/identidad/identidad.service';
import { SesionComun } from 'src/identidad/sesion-comun.decorator';
import { AuthService } from './auth.service';
import { Auth } from './decorators/auth.decorators';
import { IntentosUnionGuard } from './guard/intentos-union.guard';
import { Public } from './decorators/public.decorator';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { UnionDto } from './dto/union.dto';
import { Role } from './enums/role.enum';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly identidad: IdentidadService,
  ) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('register')
  register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  /** La pantalla de entrada pregunta aquí hasta que StarboardSilver despierte. */
  @Public()
  @Get('lista')
  async lista() {
    return { lista: await this.identidad.lista() };
  }

  /** Si puede unir su cuenta con la de StarboardSilver. */
  @Get('union')
  async union(@SesionComun() sesion?: string) {
    if (!this.identidad.activa || !sesion)
      return { disponible: false, unida: false };
    const { unida } = await this.identidad.estado(sesion);
    return { disponible: !unida, unida };
  }

  @UseGuards(IntentosUnionGuard)
  @Throttle({ default: { limit: 10, ttl: 15 * 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('union')
  unir(@ActiveUser() { id }: ActiveUserInterface, @Body() datos: UnionDto) {
    return this.authService.unir(id, datos);
  }

  @Get('profile')
  @Auth(Role.USER)
  profile(@ActiveUser() user: ActiveUserInterface) {
    return user;
  }

  @Get('profile2')
  @Auth(Role.ADMIN)
  profile2(@ActiveUser() user: ActiveUserInterface) {
    return user;
  }
}
