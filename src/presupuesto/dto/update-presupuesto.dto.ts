import { PartialType } from '@nestjs/mapped-types';
import { CreatePresupuestoDto } from './create-presupuesto.dto';
import { IMPORTE_MAXIMO } from 'src/common/dto-comunes';
import { IsInt, IsOptional, IsArray, IsNumber, Min, Max } from 'class-validator';

export class UpdatePresupuestoDto extends PartialType(CreatePresupuestoDto) {
  
  // Permitir actualizar los usuarios asociados
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  userIds?: number[];

  // 🔹 Permitir actualizar el progreso del presupuesto (0 a 100)
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  porcentajeCumplido?: number;

  /** Importe gastado en total. Manda sobre el porcentaje, que es entero y no llega al céntimo. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(IMPORTE_MAXIMO)
  usado?: number;
}
