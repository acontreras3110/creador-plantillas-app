/** plural(1, 'variable') -> "1 variable"; plural(2, 'variable') -> "2 variables". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
