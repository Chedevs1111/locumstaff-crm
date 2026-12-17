/** True if the text contains a valid South African ID number (real date + check digit). */
export function containsSaId(text: string): boolean {
  return (text.match(/(?<!\d)\d{6}[ -]?\d{4}[ -]?\d{3}(?!\d)/g) ?? []).some((match) => {
    const id = match.replace(/\D/g, '');
    const [month, day] = [Number(id.slice(2, 4)), Number(id.slice(4, 6))];
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const sum = [...id].reverse().reduce((total, ch, i) => {
      const n = Number(ch) * (i % 2 ? 2 : 1);
      return total + (n > 9 ? n - 9 : n);
    }, 0);
    return sum % 10 === 0;
  });
}
