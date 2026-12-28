import { IsArray, IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { IMPORTE_MAXIMO, Recortado } from 'src/common/dto-comunes';

export enum TypeAccountEnum {
  PERSONAL = 'personal',
  FAMILIAR = 'familiar',
}

export class CreateAccountDto {
  @IsString()
  name: string;

  @Recortado()
  @IsString()
  @IsNotEmpty()
  type: string;

  @IsNumber()
  @Min(-IMPORTE_MAXIMO)
  @Max(IMPORTE_MAXIMO)
  balance: number;

  @IsEnum(TypeAccountEnum)
  typeAccount: TypeAccountEnum;

  @IsOptional()
  @IsArray()
  userIds?: number[]; 

  @IsNumber()
  bankId: number;
}
