import { OmitType, PartialType } from '@nestjs/mapped-types';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { IMPORTE_MAXIMO, Recortado } from 'src/common/dto-comunes';
import { CreateAccountDto, TypeAccountEnum } from './create-account.dto';

/** `PartialType` dejaría pasar `null`: aquí se pueden omitir, pero no vaciar. */
const SiViene = (campo: 'type' | 'typeAccount' | 'balance') =>
  ValidateIf((dto: UpdateAccountDto) => dto[campo] !== undefined);

export class UpdateAccountDto extends PartialType(
  OmitType(CreateAccountDto, ['type', 'typeAccount', 'balance'] as const),
) {
  @SiViene('type')
  @Recortado()
  @IsString()
  @IsNotEmpty()
  type?: string;

  @SiViene('typeAccount')
  @IsEnum(TypeAccountEnum)
  typeAccount?: TypeAccountEnum;

  @SiViene('balance')
  @IsNumber()
  @Min(-IMPORTE_MAXIMO)
  @Max(IMPORTE_MAXIMO)
  balance?: number;
}
