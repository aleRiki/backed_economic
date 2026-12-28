import { marcaDe } from './marca';

describe('marcaDe', () => {
  it.each([
    ['4111111111111111', 'visa'],
    ['5105105105105100', 'mastercard'],
    ['5555555555554444', 'mastercard'],
    ['2221000000000009', 'mastercard'],
    ['2720990000000007', 'mastercard'],
    ['378282246310005', 'amex'],
    ['341111111111111', 'amex'],
    ['6011111111111117', 'discover'],
    ['6445644564456445', 'discover'],
    ['6500000000000002', 'discover'],
    ['30569309025904', 'diners'],
    ['36227206271667', 'diners'],
    ['3530111333300000', 'jcb'],
    ['6200000000000005', 'unionpay'],
    ['6759649826438453', 'maestro'],
    ['5018000000000009', 'maestro'],
    ['9204000000000000', 'cubana'],
    ['9205000000000000', 'cubana'],
    ['9225000000000000', 'cubana'],
    ['9235000000000000', 'cubana'],
  ])('%s es %s', (numero, marca) => expect(marcaDe(numero)).toBe(marca));

  it.each([
    ['', 'vacío'],
    ['2220990000000000', 'justo antes del rango de Mastercard'],
    ['2721000000000000', 'justo después'],
    ['5600000000000000', 'sin red conocida'],
    ['3527000000000000', 'justo antes de JCB'],
    ['9100000000000000', 'nacional desconocida'],
  ])('%s no se reconoce (%s)', (numero) => expect(marcaDe(numero)).toBeNull());
});
