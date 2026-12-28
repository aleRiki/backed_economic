import {
  IsInt,
  IsNotEmpty,
  IsString,
  IsOptional,
  IsIn,
  IsISO8601,
  Matches,
} from 'class-validator';
import { Importe } from 'src/common/dto-comunes';

export class CreateMetaDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsIn(['gasto', 'ahorro'])
  type: 'gasto' | 'ahorro';

  @Importe()
  amount: number;

  @IsInt()
  @IsOptional()
  presupuestoId?: number;

  @IsInt()
  @IsOptional()
  cardId?: number;

  @IsInt()
  @IsOptional()
  accountId?: number;

  @IsInt({ each: true })
  @IsOptional()
  userIds?: number[];

  /** Día en que se quiere cumplir, «AAAA-MM-DD»; `null` la quita. */
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fecha?: string | null;
}
