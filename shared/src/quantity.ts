// 계획서 8.2절: 입력 끝에 1~99의 숫자가 따로 붙어 있으면(또는 한글 이름 바로 뒤에 붙어 있으면) 수량으로 본다.
// '우유 2' → 우유 ×2. '계란 30구', '콜라 1.5L'는 숫자가 낱말의 일부라 그대로 이름이다.

export interface ParsedShoppingInput {
  title: string;
  quantity: number;
}

export function parseShoppingInput(input: string): ParsedShoppingInput {
  const text = input.trim().replace(/\s+/g, ' ');
  const m = /^(.*\S) (\d{1,2})$/.exec(text);
  if (m) {
    const quantity = Number(m[2]);
    const title = m[1]!;
    // '콜라 1.5 2'는 되지만 '버전 1. 5'처럼 앞이 숫자·기호로 끝나 애매한 경우는 건드리지 않는다.
    if (quantity >= 1 && quantity <= 99 && !/[\d.,]$/.test(title)) {
      return { title, quantity };
    }
  }
  // 한글 이름 바로 뒤에 붙여 쓴 숫자도 수량으로 본다: '우유2' → 우유 ×2.
  // 'A4', 'M2'처럼 영문·숫자 뒤의 숫자는 이름의 일부일 때가 많아 그대로 둔다.
  const glued = /^(.*[가-힣])(\d{1,2})$/.exec(text);
  if (glued) {
    const quantity = Number(glued[2]);
    if (quantity >= 1 && quantity <= 99) return { title: glued[1]!, quantity };
  }
  return { title: text, quantity: 1 };
}
