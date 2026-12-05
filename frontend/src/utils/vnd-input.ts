/** Display formatting only; keep the raw digits unchanged for the form. */
export function formatVndDigits(value: string | number): string {
  return String(value).replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatVndEdit(value: string, start: number, end = start) {
  const digits = value.replace(/\D/g, '');
  const formatted = formatVndDigits(digits);
  const position = (offset: number) => {
    const count = value.slice(0, offset).replace(/\D/g, '').length;
    if (!count) return 0;
    let seen = 0;
    for (let index = 0; index < formatted.length; index++) {
      if (/\d/.test(formatted[index]) && ++seen === count) return index + 1;
    }
    return formatted.length;
  };
  return { digits, formatted, start: position(start), end: position(end) };
}

/** Delete by digit position, independent of moving thousands separators. */
export function deleteVndDigits(value: string, start: number, end: number, key: string) {
  if (key !== 'Backspace' && key !== 'Delete') return null;
  const digits = value.replace(/\D/g, '');
  let from = value.slice(0, start).replace(/\D/g, '').length;
  let to = value.slice(0, end).replace(/\D/g, '').length;
  if (start === end) {
    if (key === 'Backspace') from = Math.max(0, from - 1);
    else to = Math.min(digits.length, to + 1);
  }
  return { value: digits.slice(0, from) + digits.slice(to), caret: from };
}
