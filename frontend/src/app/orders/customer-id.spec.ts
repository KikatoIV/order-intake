import { generateCustomerId } from './customer-id';

describe('generateCustomerId', () => {
  it('returns CUST- plus eight uppercase alphanumeric characters', () => {
    const id = generateCustomerId(() => 0);
    expect(id).toMatch(/^CUST-[A-Z0-9]{8}$/);
  });
});