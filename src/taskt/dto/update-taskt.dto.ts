import { PartialType } from '@nestjs/swagger';
import { CreateTasktDto } from './create-taskt.dto';
import {
  IsOptional,
  IsNumber,
  IsBoolean,
  IsString,
  Min,
} from 'class-validator';

export class UpdateTasktDto extends PartialType(CreateTasktDto) {
  @IsOptional()
  @IsNumber()
  @Min(0)
  spentAmount?: number;

  @IsOptional()
  @IsBoolean()
  isCompleted?: boolean;

  @IsOptional()
  @IsString()
  type?: string;
}
