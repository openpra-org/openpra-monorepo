const PREFIX_LENGTH = 3;

function hexDigit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

function prefixKey(text: string, index: number): number {
  let key = 0;
  for (let offset = 0; offset < PREFIX_LENGTH; offset += 1) {
    const digit = hexDigit(text.charCodeAt(index + offset));
    if (digit < 0) return -1;
    key = key * 16 + digit;
  }
  return key;
}

class BundleIdMap {
  private readonly replacements = new Map<string, string>();
  private readonly prefixes = new Uint8Array(16 ** PREFIX_LENGTH);
  private readonly lengths: number[] = [];

  add(previous: string, next: string): void {
    const key = previous.length < PREFIX_LENGTH ? -1 : prefixKey(previous, 0);
    if (key < 0) throw new Error(`Bundle id ${previous} does not start with hexadecimal digits`);
    this.replacements.set(previous, next);
    this.prefixes[key] = 1;
    if (!this.lengths.includes(previous.length)) this.lengths.push(previous.length);
  }

  has(previous: string): boolean {
    return this.replacements.has(previous);
  }

  get(previous: string): string {
    const next = this.replacements.get(previous);
    if (next === undefined) throw new Error(`Bundle id ${previous} has no replacement`);
    return next;
  }

  rewrite(text: string): string {
    const parts: string[] = [];
    let copied = 0;
    let index = 0;
    while (index + PREFIX_LENGTH <= text.length) {
      const key = prefixKey(text, index);
      const length = key < 0 || this.prefixes[key] === 0
        ? undefined
        : this.lengths.find((candidate) => this.replacements.has(text.slice(index, index + candidate)));
      if (length === undefined) {
        index += 1;
        continue;
      }
      parts.push(text.slice(copied, index), this.get(text.slice(index, index + length)));
      index += length;
      copied = index;
    }
    if (parts.length === 0) return text;
    parts.push(text.slice(copied));
    return parts.join("");
  }
}

export { BundleIdMap };
