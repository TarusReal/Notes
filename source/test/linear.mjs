import { buildUp } from '../renderer/linear.js';
const S = '\\char"5E ', U = '\\_';
const cases = [
  // [input, expected latex, expected changed]
  ['x/y', '\\frac{x}{y}', true],
  [`x${S}2`, 'x^{2}', true],
  [`a${U}i`, 'a_{i}', true],
  [`x${U}ij`, 'x_{ij}', true],
  ['a*b', 'a\\ast b', true],
  ['(a+b)/c', '\\frac{a+b}{c}', true],
  ['\\left(a+b\\right)/c', '\\frac{a+b}{c}', true],
  ['\\left(a+b\\right)/\\left(c+d\\right)', '\\frac{a+b}{c+d}', true],
  ['a+b/c', 'a+\\frac{b}{c}', true],
  [`e${S}-x`, 'e^{-x}', true],
  [`x${S}2/3`, '\\frac{x^{2}}{3}', true],
  ['a/b/c', '\\frac{\\frac{a}{b}}{c}', true],
  [`\\int${U}0${S}1`, '\\int_{0}^{1}', true],
  [`\\sum${U}\\left(i=1\\right)${S}n`, '\\sum_{i=1}^{n}', true],
  ['x/=y', 'x\\ne y', true],
  ['x/\\in A', 'x\\notin A', true],
  ['a/<b', 'a\\nless b', true],
  ['sin', '\\sin', true],
  ['2sin', '2\\sin', true],
  ['single', 'single', false],
  [`x${S}`, `x${S}`, false],
  ['12/34', '\\frac{12}{34}', true],
  [`x${U}i${S}2`, 'x_{i}^{2}', true],
  [`x${S}\\left(n+1\\right)`, 'x^{n+1}', true],
  ['x^2/y', '\\frac{x^2}{y}', true],
  ['a/-b', '\\frac{a}{-b}', true],
  ['\\frac{a}{b}/c', '\\frac{\\frac{a}{b}}{c}', true],
  ['\\alpha/\\beta', '\\frac{\\alpha}{\\beta}', true],
  ['2x/3', '\\frac{2x}{3}', true],
  ['a+b', 'a+b', false],
  [`lim${U}\\left(x\\to0\\right)`, '\\lim_{x\\to 0}', true],
  [`x${S}a/b`, '\\frac{x^{a}}{b}', true],
  [`x${S}\\left(a/b\\right)`, 'x^{\\frac{a}{b}}', true],
  ['/x', '/x', false],
  ['x/', 'x/', false],
  [`x^2${S}3`, '{x^2}^{3}', true],
  ['\\sqrt{x}/2', '\\frac{\\sqrt{x}}{2}', true],
  ['\\mathrm{d}y/\\mathrm{d}x', '\\frac{\\mathrm{d}y}{\\mathrm{d}x}', true],
  ['\\left\\lbrack a\\right\\rbrack/2', '\\frac{\\left\\lbrack a\\right\\rbrack}{2}', true],
  ['a\\cdot b/c', 'a\\cdot\\frac{b}{c}', true],
  [`e${S}-x${S}2`, 'e^{-x^{2}}', true],
  [`\\int${U}0${S}\\infty`, '\\int_{0}^{\\infty}', true],
  [`\\int_{0}^{\\infty}e${S}-x${S}2`, '\\int_{0}^{\\infty}e^{-x^{2}}', true],
  ['\\surd\\left(\\pi\\right)/2', '\\frac{\\sqrt{\\pi}}{2}', true],
  ['\\surd x', '\\sqrt{x}', true],
  ['∛8+1', '\\sqrt[3]{8}+1', true],
  ['∜\\left(x+1\\right)', '\\sqrt[4]{x+1}', true],
  ['\\surd', '\\surd', false],
  [`x${U}i${S}2`, 'x_{i}^{2}', true],
  [`x${S}2${U}i`, 'x^{2}_{i}', true],
];
const deepCases = [
  [`\\sqrt{a/b}+c${S}2`, '\\sqrt{\\frac{a}{b}}+c^{2}'],
  ['\\frac{x/y}{2}', '\\frac{\\frac{x}{y}}{2}'],
  ['\\begin{pmatrix}a/b&c\\\\d&e\\end{pmatrix}', '\\begin{pmatrix}\\frac{a}{b}&c\\\\d&e\\end{pmatrix}'],
  ['\\text{a/b}', '\\text{a/b}'],
  [`\\left(x${S}2\\right)`, '\\left(x^{2}\\right)'],
  ['\\left\\langle x\\right\\rangle', '\\left\\langle x\\right\\rangle'],
  ['\\left\\lfloor a/b\\right\\rfloor', '\\left\\lfloor\\frac{a}{b}\\right\\rfloor'],
];
let fail = 0;
for (const [inp, exp, ch] of cases) {
  const r = buildUp(inp);
  const ok = r.latex === exp && r.changed === ch;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${JSON.stringify(inp)} -> ${JSON.stringify(r.latex)}${ok ? '' : `   expected ${JSON.stringify(exp)} changed=${ch} got changed=${r.changed}`}`);
}
for (const [inp, exp] of deepCases) {
  const r = buildUp(inp, { deep: true });
  const ok = r.latex === exp;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} deep ${JSON.stringify(inp)} -> ${JSON.stringify(r.latex)}${ok ? '' : `   expected ${JSON.stringify(exp)}`}`);
}
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
