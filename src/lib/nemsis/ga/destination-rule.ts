/** Read only the destination assertion; never replaces or weakens the official rules. */
export function gaSchematronDestinationCodes(schematron: string): ReadonlySet<string> {
  const assertions = [...schematron.matchAll(/<(?:[\w-]+:)?assert\b[^>]*>/g)].map(m => m[0]);
  const assertion = assertions.find(a => /\bid="RestrictByDestinationCode"/.test(a));
  const test = assertion?.match(/\btest="([^"]*)"/)?.[1];
  return new Set([...(test ?? '').matchAll(/'([^']*)'/g)].map(m => m[1]).filter(Boolean));
}