import { IsInt, IsNotEmpty, IsNumber, IsString, IsPositive, IsOptional, Max } from 'class-validator';
import { IMPORTE_MAXIMO } from 'src/common/dto-comunes';

export class CreatePresupuestoDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsNumber()
  @IsPositive()
  @Max(IMPORTE_MAXIMO)
  presupuesto: number;

  // Relación ManyToOne con Card
  @IsInt()
  @IsNotEmpty()
  cardId: number;

  // Relación ManyToMany con User (opcional)
  @IsOptional()
  @IsInt({ each: true })
  userIds?: number[];
}
