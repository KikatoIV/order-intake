const ALPHANUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export function generateCustomerId(random: () => number = Math.random): string {
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += ALPHANUM[Math.floor(random() * ALPHANUM.length)];
  }
  return `CUST-${suffix}`;
}