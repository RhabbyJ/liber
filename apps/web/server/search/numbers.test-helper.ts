/** Numbers from 0 to 1 that look random and are the same in every run, so a test that fails today fails tomorrow. */
export function numbers(seed: number) {
  let now = seed;
  return () => (now = (now * 16_807) % 2_147_483_647) / 2_147_483_647;
}
