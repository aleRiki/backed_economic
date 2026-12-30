import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { IsOptional, Matches } from 'class-validator';
import { SesionComun } from 'src/identidad/sesion-comun.decorator';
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
  listar(@SesionComun() sesion?: string) {
    return this.empresa.listar(sesion);
  }

  @Get(':id')
  ver(
    @Param('id', ParseIntPipe) empresaId: number,
    @Query() { mes }: ConsultaMesDto,
    @SesionComun() sesion?: string,
  ) {
    return this.empresa.ver(empresaId, mes, sesion);
  }
}
