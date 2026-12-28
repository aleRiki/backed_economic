import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
} from 'class-validator';
import { MARCAS, type Marca } from '../marca';

export class CreateCardDto {
  /** Completo o solo las cuatro últimas cifras; nunca se guarda completo. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replace(/[\s-]/g, '') : value,
  )
  @IsString()
  @Matches(/^\d{4,19}$/, {
    message: 'El número de tarjeta debe tener entre 4 y 19 cifras.',
  })
  number: string;

  /** Solo cuenta si el número no permite saberla. */
  @IsOptional()
  @IsIn(MARCAS, { message: 'La marca de la tarjeta no es válida.' })
  marca?: Marca | null;

  @IsNumber({}, { message: 'Account ID must be a number' })
  @IsPositive()
  @IsNotEmpty()
  account: number;
}
