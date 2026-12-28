import { PartialType } from '@nestjs/swagger';
import { CreateTasktDto } from './create-taskt.dto';
import {
  IsOptional,
  IsNumber,
  IsBoolean,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { IMPORTE_MAXIMO } from 'src/common/dto-comunes';

export class UpdateTasktDto extends PartialType(CreateTasktDto) {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(IMPORTE_MAXIMO)
  spentAmount?: number;

  @IsOptional()
  @IsBoolean()
  isCompleted?: boolean;

  @IsOptional()
  @IsString()
  type?: string;
}
