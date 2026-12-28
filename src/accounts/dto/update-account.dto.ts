import { OmitType, PartialType } from '@nestjs/mapped-types';
import { IsEnum, IsNotEmpty, IsString, ValidateIf } from 'class-validator';
import { CreateAccountDto, TypeAccountEnum } from './create-account.dto';

/** `PartialType` dejaría pasar `null`: aquí se pueden omitir, pero no vaciar. */
const SiViene = (campo: 'type' | 'typeAccount') =>
  ValidateIf((dto: UpdateAccountDto) => dto[campo] !== undefined);

export class UpdateAccountDto extends PartialType(
  OmitType(CreateAccountDto, ['type', 'typeAccount'] as const),
) {
  @SiViene('type')
  @IsString()
  @IsNotEmpty()
  type?: string;

  @SiViene('typeAccount')
  @IsEnum(TypeAccountEnum)
  typeAccount?: TypeAccountEnum;
}
