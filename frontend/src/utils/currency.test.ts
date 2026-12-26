import { formatCents } from './currency';

describe('formatCents', () => {
  it('formats cents as a currency string', () => {
    expect(formatCents(9999)).toBe('COP\u00a099.99');
  });

  it('formats zero correctly', () => {
    expect(formatCents(0)).toBe('COP\u00a00');
  });
});
