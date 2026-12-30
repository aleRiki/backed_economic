import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Auth } from 'src/auth/decorators/auth.decorators';
import { Role } from 'src/auth/enums/role.enum';
import { IntentosUnionGuard } from 'src/auth/guard/intentos-union.guard';
import { ActiveUser } from 'src/common/active-user/active-user.decorator';
import type { ActiveUserInterface } from 'src/common/interfaces/active-user.interface';
import { ContactosService } from './contactos.service';
import { BuscarDto } from './dto/buscar.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly contactos: ContactosService,
  ) {}

  @Auth(Role.ADMIN)
  @Post()
  create(@Body() { rol, ...datos }: CreateUserDto) {
    return this.usersService.create({ ...datos, role: rol ?? Role.USER });
  }

  /** Quienes comparten algo con quien pregunta; a un administrador, todos. */
  @Get()
  findAll(@ActiveUser() { id, role }: ActiveUserInterface) {
    return role === Role.ADMIN
      ? this.usersService.findAll()
      : this.contactos.lista(id);
  }

  /** Por POST: el correo no debe quedar en los registros como parte de la dirección. */
  @UseGuards(IntentosUnionGuard)
  @Throttle({ default: { limit: 20, ttl: 15 * 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('buscar')
  buscar(
    @ActiveUser() { id }: ActiveUserInterface,
    @Body() { email }: BuscarDto,
  ) {
    return this.contactos.buscar(id, email);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @ActiveUser() actor: ActiveUserInterface,
  ) {
    return this.usersService.findOne(id, actor);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateUserDto: UpdateUserDto,
    @ActiveUser() actor: ActiveUserInterface,
  ) {
    return this.usersService.update(id, updateUserDto, actor);
  }

  @Delete(':id')
  remove(
    @Param('id', ParseIntPipe) id: number,
    @ActiveUser() actor: ActiveUserInterface,
  ) {
    return this.usersService.remove(id, actor);
  }
}
