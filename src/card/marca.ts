export const MARCAS = [
  'visa',
  'mastercard',
  'amex',
  'discover',
  'diners',
  'jcb',
  'unionpay',
  'maestro',
  'cubana',
] as const;
export type Marca = (typeof MARCAS)[number];

/** Primeras cifras de cada red. Las cubanas son nacionales, sin red internacional. */
const PREFIJOS: [Marca, RegExp][] = [
  ['visa', /^4/],
  ['mastercard', /^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)/],
  ['amex', /^3[47]/],
  ['discover', /^(6011|64[4-9]|65)/],
  ['diners', /^(30[0-5]|309|36|38|39)/],
  ['jcb', /^35(2[89]|[3-8]\d)/],
  ['unionpay', /^62/],
  ['maestro', /^(5018|5020|5038|5893|6304|639|67)/],
  ['cubana', /^(9204|9205|9225|9235)/],
];

export const marcaDe = (numero: string): Marca | null =>
  PREFIJOS.find(([, prefijo]) => prefijo.test(numero))?.[0] ?? null;

/** Lo único que se guarda o se entrega de un número de tarjeta. */
export const ultimasCuatro = (numero: string) => numero.slice(-4);

/** TypeORM también lo llama con `null` al cargar algo que no tiene tarjeta. */
export const recorte = {
  to: (numero?: string) => numero?.slice(-4),
  from: (numero: string | null) => numero?.slice(-4) ?? null,
};
