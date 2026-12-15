const PATIENT_CODE_PATTERN = /^([A-Z]+)(\d{2})$/i;

export function patientCodeToOrdinal(code: string): bigint {
  const match = PATIENT_CODE_PATTERN.exec(code);
  if (!match) return 0n;

  const prefix = match[1].toUpperCase();
  const suffix = Number(match[2]);
  if (suffix < 1 || suffix > 99) return 0n;

  let prefixValue = 0n;
  for (const letter of prefix) {
    prefixValue = prefixValue * 26n + BigInt(letter.charCodeAt(0) - 65);
  }

  let prefixOffset = 0n;
  let prefixesOfLength = 26n;
  for (let length = 1; length < prefix.length; length += 1) {
    prefixOffset += prefixesOfLength;
    prefixesOfLength *= 26n;
  }

  return (prefixOffset + prefixValue) * 99n + BigInt(suffix);
}

export function patientCodeFromOrdinal(ordinal: bigint): string {
  if (ordinal < 1n) throw new RangeError('Patient ID ordinals must be positive.');

  const zeroBasedOrdinal = ordinal - 1n;
  const prefixIndex = zeroBasedOrdinal / 99n;
  const suffix = zeroBasedOrdinal % 99n + 1n;
  let prefixLength = 1;
  let prefixOffset = 0n;
  let prefixesOfLength = 26n;

  while (prefixIndex >= prefixOffset + prefixesOfLength) {
    prefixOffset += prefixesOfLength;
    prefixesOfLength *= 26n;
    prefixLength += 1;
  }

  let prefixValue = prefixIndex - prefixOffset;
  const letters: string[] = [];
  while (letters.length < prefixLength) {
    letters.push(String.fromCharCode(65 + Number(prefixValue % 26n)));
    prefixValue /= 26n;
  }

  return `${letters.reverse().join('')}${suffix.toString().padStart(2, '0')}`;
}
