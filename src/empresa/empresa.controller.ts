import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { IsOptional, Matches } from 'class-validator';
import { ActiveUser } from 'src/common/active-user/active-user.decorator';
import type { ActiveUserInterface } from 'src/common/interfaces/active-user.interface';
import { EmpresaService } from './empresa.service';

class ConsultaMesDto {
  @IsOptional()
  @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/, {
    message: 'El mes debe tener la forma 2026-11.',
  })
  mes?: string;
}

/** Siempre pregunta por la persona de la sesión. */
@Controller('empresa')
export class EmpresaController {
  constructor(private readonly empresa: EmpresaService) {}

  @Get()
  listar(@ActiveUser() { id }: ActiveUserInterface) {
    return this.empresa.listar(id);
  }

  @Get(':id')
  ver(
    @Param('id', ParseIntPipe) empresaId: number,
    @Query() { mes }: ConsultaMesDto,
    @ActiveUser() { id }: ActiveUserInterface,
  ) {
    return this.empresa.ver(id, empresaId, mes);
  }
}
