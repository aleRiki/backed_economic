import {
  IsInt,
  IsNotEmpty,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class CreateCheckoutDto {
  /** En la unidad mínima de la moneda (céntimos). */
  @IsInt()
  @IsPositive()
  amount: number;

  @IsString()
  @Matches(/^[a-z]{3}$/i, { message: 'currency debe ser un código ISO 4217' })
  currency: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;
}
